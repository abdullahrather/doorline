// Package httpapi is Doorline's HTTP API. The routes and types come from api/openapi.yaml
// (api.gen.go); the handlers are in this package.
package httpapi

import (
	"context"
	"encoding/json"
	"errors"
	"log/slog"
	"net"
	"net/http"
	"net/netip"
	"strings"
	"sync"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/abdullahrather/doorline/server/internal/ai"
	"github.com/abdullahrather/doorline/server/internal/db"
	"github.com/abdullahrather/doorline/server/internal/live"
	"github.com/abdullahrather/doorline/server/internal/mail"
	"github.com/abdullahrather/doorline/server/internal/queue"
	"github.com/abdullahrather/doorline/server/internal/ratelimit"
	"github.com/abdullahrather/doorline/server/internal/telemetry"
	"github.com/abdullahrather/doorline/server/internal/tickets"
)

// Pinger is anything the health check can ask whether it is reachable.
type Pinger interface {
	Ping(ctx context.Context) error
}

// Database is the PostgreSQL pool: queries, transactions and the health check.
type Database interface {
	db.DBTX
	Pinger
	Begin(ctx context.Context) (pgx.Tx, error)
}

// Server holds what the handlers need.
type Server struct {
	DB    Database
	Redis Pinger
	Mail  mail.Sender
	// Sign-ups, sign-ins and account emails asked for, per network address.
	AccountLimit ratelimit.Limiter
	// Sign-in attempts per email address and network address.
	LoginLimit ratelimit.Limiter
	// Emails asked for (confirmation, password reset) per address.
	EmailLimit ratelimit.Limiter
	// Orders per network address.
	OrderLimit ratelimit.Limiter
	// Waiting room challenges per network address.
	QueueLimit ratelimit.Limiter
	// Queue is the waiting room for events that have one.
	Queue queue.Room
	// Live tells events' live dashboards about changes.
	Live live.Hub
	// TrustedProxies are the addresses, such as the website's server, whose X-Forwarded-For
	// header names the caller they ask for. Anyone else's is ignored.
	TrustedProxies []netip.Prefix
	// Payments takes payments; nil when no Stripe key is set, and then paid orders can't be paid.
	Payments Payments
	// AI writes and explains; nil when no model is set up, and then those features are off.
	AI ai.Model
	// AILimit caps the questions to the model per organisation, because each one costs.
	AILimit ratelimit.Limiter
	// VisitorAILimit and EventAILimit cap what visitors ask the model about events, per network
	// address and per event.
	VisitorAILimit ratelimit.Limiter
	EventAILimit   ratelimit.Limiter
	// TicketKeys seals the keys that sign events' tickets.
	TicketKeys tickets.Keys
	// WebURL is the website's address, for links in emails, such as "http://localhost:3000".
	WebURL string
	Log    *slog.Logger

	mailing sync.WaitGroup // emails being sent in the background
	// ended closes when EndStreams is called; made on first use.
	ended     chan struct{}
	endedMade sync.Once
	endedOnce sync.Once
}

func (s *Server) streamsEnded() <-chan struct{} {
	s.endedMade.Do(func() { s.ended = make(chan struct{}) })
	return s.ended
}

// EndStreams ends the open live streams, which never end by themselves, so a shutdown doesn't
// wait for them. Register it with http.Server.RegisterOnShutdown.
func (s *Server) EndStreams() {
	s.streamsEnded()
	s.endedOnce.Do(func() { close(s.ended) })
}

var _ StrictServerInterface = (*Server)(nil)

func (s *Server) queries() *db.Queries { return db.New(s.DB) }

// Handler returns the API's routes.
func (s *Server) Handler() http.Handler {
	strict := NewStrictHandlerWithOptions(s, []StrictMiddlewareFunc{s.authenticate}, StrictHTTPServerOptions{
		RequestErrorHandlerFunc: func(w http.ResponseWriter, r *http.Request, err error) {
			if _, ok := errors.AsType[*http.MaxBytesError](err); ok {
				writeError(w, http.StatusRequestEntityTooLarge, "too_large", "The request body is too large.", nil)
				return
			}
			writeError(w, http.StatusUnprocessableEntity, "invalid", "The request body is not valid JSON for this endpoint.", nil)
		},
		ResponseErrorHandlerFunc: func(w http.ResponseWriter, r *http.Request, err error) {
			// The route, not the path: order and ticket links hold a secret.
			s.Log.ErrorContext(r.Context(), "request failed", "route", r.Pattern, "err", err)
			writeError(w, http.StatusInternalServerError, "internal", "Something went wrong.", nil)
		},
	})
	api := HandlerWithOptions(strict, StdHTTPServerOptions{
		ErrorHandlerFunc: func(w http.ResponseWriter, r *http.Request, err error) {
			writeError(w, http.StatusUnprocessableEntity, "invalid", err.Error(), nil)
		},
	})
	// Stripe's calls are signed over the raw body, so they skip the generated handler.
	mux := http.NewServeMux()
	mux.HandleFunc("POST /stripe/webhook", s.stripeWebhook)
	mux.HandleFunc("GET /organisations/{organisationId}/events/{eventId}/live", s.liveReport)
	mux.HandleFunc("GET /organisations/{organisationId}/events/{eventId}/exports/orders.csv", s.exportOrders)
	mux.HandleFunc("GET /organisations/{organisationId}/events/{eventId}/exports/attendees.csv", s.exportAttendees)
	mux.HandleFunc("POST /organisations/{organisationId}/questions", s.askAboutSales)
	mux.HandleFunc("POST /public/events/{slug}/questions", s.askAboutEvent)
	mux.Handle("/", api)
	return s.withClientIP(limitBody(telemetry.Handler(mux)))
}

// maxBodySize caps request bodies, so nobody can fill the memory before validation runs.
const maxBodySize = 1 << 20

func limitBody(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		r.Body = http.MaxBytesReader(w, r.Body, maxBodySize)
		next.ServeHTTP(w, r)
	})
}

// GetHealth answers 200 when the database and Redis respond, and 503 naming what doesn't.
func (s *Server) GetHealth(ctx context.Context, _ GetHealthRequestObject) (GetHealthResponseObject, error) {
	ctx, cancel := context.WithTimeout(ctx, 2*time.Second)
	defer cancel()

	health := Health{Database: HealthDatabaseOk, Redis: HealthRedisOk}
	if err := s.DB.Ping(ctx); err != nil {
		health.Database = HealthDatabaseUnreachable
		s.Log.Warn("health: database unreachable", "err", err)
	}
	if err := s.Redis.Ping(ctx); err != nil {
		health.Redis = HealthRedisUnreachable
		s.Log.Warn("health: redis unreachable", "err", err)
	}
	if health.Database != HealthDatabaseOk || health.Redis != HealthRedisOk {
		return GetHealth503JSONResponse(health), nil
	}
	return GetHealth200JSONResponse(health), nil
}

// GetFeatures tells clients which optional features to offer.
func (s *Server) GetFeatures(context.Context, GetFeaturesRequestObject) (GetFeaturesResponseObject, error) {
	return GetFeatures200JSONResponse{Ai: s.AI != nil}, nil
}

type contextKey int

const (
	clientIPKey contextKey = iota
	userKey
	tokenHashKey
)

// withClientIP keeps the caller's network address for rate limits. A trusted proxy's
// X-Forwarded-For names the caller: the address nearest the end that isn't a trusted proxy.
func (s *Server) withClientIP(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		next.ServeHTTP(w, r.WithContext(context.WithValue(r.Context(), clientIPKey, s.callerAddress(r))))
	})
}

func (s *Server) callerAddress(r *http.Request) string {
	host, _, err := net.SplitHostPort(r.RemoteAddr)
	if err != nil {
		host = r.RemoteAddr
	}
	addr, err := netip.ParseAddr(host)
	if err != nil {
		return host
	}
	addr = addr.Unmap()
	hops := strings.Split(strings.Join(r.Header.Values("X-Forwarded-For"), ","), ",")
	for i := len(hops) - 1; i >= 0 && s.trusted(addr); i-- {
		hop, err := netip.ParseAddr(strings.TrimSpace(hops[i]))
		if err != nil {
			break
		}
		addr = hop.Unmap()
	}
	return addr.String()
}

func (s *Server) trusted(addr netip.Addr) bool {
	for _, prefix := range s.TrustedProxies {
		if prefix.Contains(addr) {
			return true
		}
	}
	return false
}

func clientIP(ctx context.Context) string {
	ip, _ := ctx.Value(clientIPKey).(string)
	return ip
}

func writeError(w http.ResponseWriter, status int, code, message string, fields map[string]string) {
	body := Error{Code: code, Message: message}
	if len(fields) > 0 {
		body.Fields = &fields
	}
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(body)
}

// isNoRows reports whether a query found nothing.
func isNoRows(err error) bool { return errors.Is(err, pgx.ErrNoRows) }
