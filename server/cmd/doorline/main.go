// Command doorline runs the Doorline API server.
package main

import (
	"cmp"
	"context"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"os"
	"os/signal"
	"strings"
	"syscall"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/redis/go-redis/v9"

	"github.com/abdullahrather/doorline/server/internal/ai"
	"github.com/abdullahrather/doorline/server/internal/config"
	"github.com/abdullahrather/doorline/server/internal/httpapi"
	"github.com/abdullahrather/doorline/server/internal/live"
	"github.com/abdullahrather/doorline/server/internal/mail"
	"github.com/abdullahrather/doorline/server/internal/payments"
	"github.com/abdullahrather/doorline/server/internal/queue"
	"github.com/abdullahrather/doorline/server/internal/ratelimit"
	"github.com/abdullahrather/doorline/server/internal/telemetry"
	"github.com/abdullahrather/doorline/server/internal/tickets"
	"github.com/abdullahrather/doorline/server/migrations"
)

func main() {
	log := slog.New(slog.NewJSONHandler(os.Stdout, nil))
	if err := run(log); err != nil {
		log.Error("server stopped", "err", err)
		os.Exit(1)
	}
}

func run(log *slog.Logger) error {
	cfg, err := config.FromEnv()
	if err != nil {
		return err
	}
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	telemetryLog, stopTelemetry, err := telemetry.Start(ctx)
	if err != nil {
		return err
	}
	measured := telemetryLog != nil
	if measured {
		log = slog.New(slog.NewMultiHandler(log.Handler(), telemetryLog))
	}
	defer func() {
		// Last, so it also sends what the shutdown itself logs.
		stopCtx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		if err := stopTelemetry(stopCtx); err != nil {
			log.Warn("telemetry not sent", "err", err)
		}
	}()

	dbConfig, err := pgxpool.ParseConfig(cfg.DatabaseURL)
	if err != nil {
		return err
	}
	if measured {
		telemetry.Postgres(dbConfig)
	}
	db, err := pgxpool.NewWithConfig(ctx, dbConfig)
	if err != nil {
		return err
	}
	defer db.Close()

	redisOptions, err := redis.ParseURL(cfg.RedisURL)
	if err != nil {
		return err
	}
	rdb := redis.NewClient(redisOptions)
	defer func() { _ = rdb.Close() }()
	if measured {
		if err := errors.Join(telemetry.PostgresPool(db), telemetry.Redis(rdb)); err != nil {
			return err
		}
	}

	if err := migrations.Up(ctx, db); err != nil {
		return err
	}

	api := &httpapi.Server{
		DB:             db,
		Redis:          redisPinger{rdb},
		Mail:           mail.SMTP{Addr: cfg.SMTPAddr, From: cfg.MailFrom},
		AccountLimit:   ratelimit.Limiter{Redis: rdb, Limit: 50, Window: 15 * time.Minute},
		LoginLimit:     ratelimit.Limiter{Redis: rdb, Limit: 10, Window: 15 * time.Minute},
		EmailLimit:     ratelimit.Limiter{Redis: rdb, Limit: 5, Window: time.Hour},
		OrderLimit:     ratelimit.Limiter{Redis: rdb, Limit: 20, Window: 15 * time.Minute},
		QueueLimit:     ratelimit.Limiter{Redis: rdb, Limit: 30, Window: time.Minute},
		AILimit:        ratelimit.Limiter{Redis: rdb, Limit: 30, Window: time.Hour},
		VisitorAILimit: ratelimit.Limiter{Redis: rdb, Limit: 30, Window: time.Hour},
		EventAILimit:   ratelimit.Limiter{Redis: rdb, Limit: 300, Window: time.Hour},
		Live:           live.Hub{Redis: rdb},
		Queue:          queue.Room{Redis: rdb, ProofBits: cfg.QueueProofBits, PassFor: 15 * time.Minute},
		TrustedProxies: cfg.TrustedProxies,
		WebURL:         cfg.WebURL,
		Log:            log,
	}
	if cfg.TicketKeySecret != nil {
		if api.TicketKeys, err = tickets.NewKeys(cfg.TicketKeySecret); err != nil {
			return err
		}
	} else {
		log.Warn("TICKET_KEY_SECRET is not set: the keys that sign tickets are stored unencrypted")
	}
	if err := api.SealTicketKeys(ctx); err != nil {
		return err
	}
	if len(os.Args) > 1 && os.Args[1] == "demo" {
		return createDemo(ctx, api, strings.Join(os.Args[2:], " "), cfg.WebURL)
	}
	if cfg.StripeSecretKey != "" {
		api.Payments = payments.NewStripe(cfg.StripeSecretKey, cfg.StripeWebhookSecret, "")
	} else {
		log.Warn("STRIPE_SECRET_KEY is not set: paid orders can't be paid")
	}
	switch {
	case cfg.AnthropicKey != "":
		api.AI = ai.NewClaude(cfg.AnthropicKey, cmp.Or(cfg.AIModel, ai.DefaultClaudeModel), "", log)
	case cfg.AIBaseURL != "":
		api.AI = &ai.Compatible{BaseURL: cfg.AIBaseURL, Model: cfg.AIModel, Key: cfg.AIKey, ReasoningEffort: cfg.AIReasoningEffort, Log: log}
	default:
		log.Info("no AI model is set: the AI features are off")
	}
	srv := &http.Server{
		Addr:              cfg.Addr,
		Handler:           api.Handler(),
		ReadHeaderTimeout: 10 * time.Second,
	}
	srv.RegisterOnShutdown(api.EndStreams)

	go api.RemindEvery(ctx, 5*time.Minute)
	go api.CleanUpEvery(ctx, time.Hour)

	errs := make(chan error, 1)
	go func() {
		log.Info("listening", "addr", cfg.Addr)
		errs <- srv.ListenAndServe()
	}()

	select {
	case err := <-errs:
		if !errors.Is(err, http.ErrServerClosed) {
			return err
		}
	case <-ctx.Done():
		log.Info("shutting down")
	}
	shutdownCtx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	shutdownErr := srv.Shutdown(shutdownCtx)
	api.WaitForMail() // each send times out after 10 s
	return shutdownErr
}

// createDemo fills the database with demo data and prints how to look at it.
func createDemo(ctx context.Context, api *httpapi.Server, password, webURL string) error {
	demo, err := api.CreateDemo(ctx, password)
	if err != nil {
		return err
	}
	fmt.Printf(`
Doorline has a made-up organiser now. Sign in on %[1]s with your password and:

  %[2]s  owner
  %[3]s  manager
  %[4]s  door staff

A buyer's order: %[1]s/en/orders/%[5]s
`, webURL, demo.Owner, demo.Manager, demo.Door, demo.OrderToken)
	return nil
}

// redisPinger adapts the Redis client to httpapi.Pinger.
type redisPinger struct{ client *redis.Client }

func (p redisPinger) Ping(ctx context.Context) error { return p.client.Ping(ctx).Err() }
