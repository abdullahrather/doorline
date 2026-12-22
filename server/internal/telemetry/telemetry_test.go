package telemetry

import (
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"go.opentelemetry.io/otel"
	"go.opentelemetry.io/otel/codes"
	sdkmetric "go.opentelemetry.io/otel/sdk/metric"
	"go.opentelemetry.io/otel/sdk/metric/metricdata"
	sdktrace "go.opentelemetry.io/otel/sdk/trace"
	"go.opentelemetry.io/otel/sdk/trace/tracetest"
)

func TestRequestsAreRecordedByRouteWithoutTheirSecrets(t *testing.T) {
	spans, reader := tracetest.NewSpanRecorder(), sdkmetric.NewManualReader()
	otel.SetTracerProvider(sdktrace.NewTracerProvider(sdktrace.WithSpanProcessor(spans)))
	otel.SetMeterProvider(sdkmetric.NewMeterProvider(sdkmetric.WithReader(reader)))

	// The API's routes are in a mux of their own inside the server's.
	api := http.NewServeMux()
	api.HandleFunc("GET /public/orders/{token}", func(w http.ResponseWriter, _ *http.Request) { _, _ = w.Write([]byte("{}")) })
	api.HandleFunc("POST /broken", func(w http.ResponseWriter, _ *http.Request) { w.WriteHeader(500) })
	outer := http.NewServeMux()
	outer.HandleFunc("GET /live", func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Content-Type", "text/event-stream")
		if err := http.NewResponseController(w).Flush(); err != nil {
			t.Errorf("a stream can't flush: %v", err)
		}
	})
	outer.Handle("/", api)
	handler := Handler(outer)
	for _, request := range [][2]string{{"GET", "/public/orders/SECRET?q=SECRET"}, {"POST", "/broken"}, {"GET", "/live"}, {"GET", "/no/such/SECRET"}, {"SECRET", "/broken"}} {
		handler.ServeHTTP(httptest.NewRecorder(), httptest.NewRequest(request[0], request[1], nil))
	}

	var names []string
	for _, span := range spans.Ended() {
		names = append(names, span.Name())
		if strings.Contains(fmt.Sprint(span.Name(), span.Attributes()), "SECRET") {
			t.Errorf("a span holds the secret: %s %v", span.Name(), span.Attributes())
		}
		if failed := span.Status().Code == codes.Error; failed != (span.Name() == "POST /broken") {
			t.Errorf("%s: failed = %v", span.Name(), failed)
		}
	}
	if want := "[GET /public/orders/{token} POST /broken GET /live GET unknown _OTHER unknown]"; fmt.Sprint(names) != want {
		t.Errorf("spans = %v, want %s", names, want)
	}

	var got metricdata.ResourceMetrics
	if err := reader.Collect(t.Context(), &got); err != nil {
		t.Fatal(err)
	}
	histogram := got.ScopeMetrics[0].Metrics[0].Data.(metricdata.Histogram[float64])
	if len(histogram.DataPoints) != 4 { // the stream isn't timed
		t.Errorf("%d series, want 4", len(histogram.DataPoints))
	}
	if strings.Contains(fmt.Sprint(histogram), "SECRET") {
		t.Error("a metric holds the secret")
	}
}

func TestQueryName(t *testing.T) {
	for sql, want := range map[string]string{
		"-- name: GetOrder :one\nSELECT 1": "GetOrder", "select 1": "SELECT", "begin": "BEGIN",
	} {
		if got := queryName(sql); got != want {
			t.Errorf("queryName(%q) = %q, want %q", sql, got, want)
		}
	}
}
