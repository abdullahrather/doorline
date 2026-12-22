// Package telemetry sends traces, metrics and logs to an OpenTelemetry collector.
//
// Order and ticket links hold secrets, and searches hold names, so nothing here records a request's
// path or query, a query's values or a Redis key: only routes such as /public/orders/{token}.
package telemetry

import (
	"context"
	"errors"
	"log/slog"
	"net/http"
	"os"
	"strings"
	"time"

	"github.com/exaring/otelpgx"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/redis/go-redis/extra/redisotel/v9"
	"github.com/redis/go-redis/v9"
	"go.opentelemetry.io/contrib/bridges/otelslog"
	"go.opentelemetry.io/contrib/instrumentation/net/http/otelhttp"
	"go.opentelemetry.io/contrib/instrumentation/runtime"
	"go.opentelemetry.io/otel"
	"go.opentelemetry.io/otel/attribute"
	"go.opentelemetry.io/otel/codes"
	"go.opentelemetry.io/otel/exporters/otlp/otlplog/otlploghttp"
	"go.opentelemetry.io/otel/exporters/otlp/otlpmetric/otlpmetrichttp"
	"go.opentelemetry.io/otel/exporters/otlp/otlptrace/otlptracehttp"
	"go.opentelemetry.io/otel/metric"
	sdklog "go.opentelemetry.io/otel/sdk/log"
	sdkmetric "go.opentelemetry.io/otel/sdk/metric"
	"go.opentelemetry.io/otel/sdk/resource"
	sdktrace "go.opentelemetry.io/otel/sdk/trace"
	"go.opentelemetry.io/otel/trace"
)

const scope = "github.com/abdullahrather/doorline/server"

// Start sends telemetry to OTEL_EXPORTER_OTLP_ENDPOINT, such as http://localhost:4318; without it
// nothing is measured or sent. It returns the log handler to add to the server's own, nil when off,
// and a function that sends what is left. Call it before anything makes connections.
func Start(ctx context.Context) (slog.Handler, func(context.Context) error, error) {
	if os.Getenv("OTEL_EXPORTER_OTLP_ENDPOINT") == "" {
		return nil, func(context.Context) error { return nil }, nil
	}
	// OTEL_SERVICE_NAME and OTEL_RESOURCE_ATTRIBUTES come after, so they win.
	about, err := resource.New(ctx, resource.WithAttributes(attribute.String("service.name", "doorline-server")), resource.WithTelemetrySDK(), resource.WithFromEnv())
	if err != nil {
		return nil, nil, err
	}
	traces, err := otlptracehttp.New(ctx)
	if err != nil {
		return nil, nil, err
	}
	metrics, err := otlpmetrichttp.New(ctx)
	if err != nil {
		return nil, nil, err
	}
	logs, err := otlploghttp.New(ctx)
	if err != nil {
		return nil, nil, err
	}
	tracer := sdktrace.NewTracerProvider(sdktrace.WithResource(about), sdktrace.WithBatcher(traces))
	meter := sdkmetric.NewMeterProvider(sdkmetric.WithResource(about), sdkmetric.WithReader(sdkmetric.NewPeriodicReader(metrics, sdkmetric.WithInterval(15*time.Second))))
	logger := sdklog.NewLoggerProvider(sdklog.WithResource(about), sdklog.WithProcessor(sdklog.NewBatchProcessor(logs)))
	otel.SetTracerProvider(tracer)
	otel.SetMeterProvider(meter)
	stop := func(ctx context.Context) error {
		return errors.Join(tracer.Shutdown(ctx), meter.Shutdown(ctx), logger.Shutdown(ctx))
	}
	if err := runtime.Start(); err != nil {
		return nil, nil, errors.Join(err, stop(ctx))
	}
	// Calls to Stripe and the AI model go through the default transport.
	http.DefaultTransport = otelhttp.NewTransport(http.DefaultTransport)
	return otelslog.NewHandler(scope, otelslog.WithLoggerProvider(logger)), stop, nil
}

// Postgres traces the queries of the pool made from cfg, by their text without values.
func Postgres(cfg *pgxpool.Config) {
	cfg.ConnConfig.Tracer = otelpgx.NewTracer(otelpgx.WithSpanNameFunc(queryName),
		otelpgx.WithMetricOperationName(func(_ context.Context, sql string) string { return queryName(sql) }), otelpgx.WithDisableConnectionDetailsInAttributes())
}

// queryName is the name sqlc writes above a query, as in "-- name: GetOrder :one".
func queryName(sql string) string {
	if rest, ok := strings.CutPrefix(sql, "-- name: "); ok {
		if name, _, ok := strings.Cut(rest, " "); ok {
			return name
		}
	}
	verb, _, _ := strings.Cut(strings.TrimSpace(sql), " ")
	return strings.ToUpper(verb)
}

// PostgresPool measures how busy the pool is.
func PostgresPool(pool *pgxpool.Pool) error { return otelpgx.RecordStats(pool) }

// Redis traces and measures the client's commands, without their keys, which can hold an email address.
func Redis(client *redis.Client) error {
	return errors.Join(redisotel.InstrumentTracing(client, redisotel.WithDBStatement(false)), redisotel.InstrumentMetrics(client))
}

// Handler traces and times the requests next answers, under their route. next is a http.ServeMux,
// or one inside another, which notes the route on the request.
func Handler(next http.Handler) http.Handler {
	tracer := otel.Tracer(scope)
	duration, _ := otel.Meter(scope).Float64Histogram("http.server.request.duration", metric.WithUnit("s"),
		metric.WithDescription("How long requests took, without streams."),
		metric.WithExplicitBucketBoundaries(0.005, 0.01, 0.025, 0.05, 0.1, 0.2, 0.3, 0.5, 0.75, 1, 2.5, 5, 10))
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		ctx, span := tracer.Start(r.Context(), r.Method, trace.WithSpanKind(trace.SpanKindServer))
		defer span.End()
		r = r.WithContext(ctx)
		answer := &recorder{ResponseWriter: w, status: http.StatusOK}
		begun := time.Now()
		next.ServeHTTP(answer, r)

		route := r.Pattern
		if _, path, ok := strings.Cut(route, " "); ok {
			route = path
		}
		if route == "" || route == "/" {
			route = "unknown"
		}
		attributes := []attribute.KeyValue{
			attribute.String("http.request.method", method(r.Method)), attribute.String("http.route", route), attribute.Int("http.response.status_code", answer.status),
		}
		span.SetName(method(r.Method) + " " + route)
		span.SetAttributes(attributes...)
		if answer.status >= 500 {
			span.SetStatus(codes.Error, "")
		}
		// A stream lasts as long as someone watches, which says nothing about speed.
		if !strings.HasPrefix(w.Header().Get("Content-Type"), "text/event-stream") {
			duration.Record(ctx, time.Since(begun).Seconds(), metric.WithAttributes(attributes...))
		}
	})
}

// method keeps made-up methods from each becoming a series of its own.
func method(m string) string {
	switch m {
	case http.MethodGet, http.MethodHead, http.MethodPost, http.MethodPut, http.MethodPatch, http.MethodDelete, http.MethodOptions:
		return m
	}
	return "_OTHER"
}

// recorder notes the status of an answer.
type recorder struct {
	http.ResponseWriter
	status int
	wrote  bool
}

func (r *recorder) WriteHeader(status int) {
	if !r.wrote && status >= 200 {
		r.status, r.wrote = status, true
	}
	r.ResponseWriter.WriteHeader(status)
}

func (r *recorder) Write(p []byte) (int, error) {
	r.wrote = true
	return r.ResponseWriter.Write(p)
}

// Unwrap lets http.ResponseController flush streams.
func (r *recorder) Unwrap() http.ResponseWriter { return r.ResponseWriter }
