package httpapi

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"os"
	"regexp"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/redis/go-redis/v9"

	"github.com/abdullahrather/doorline/server/internal/live"
	"github.com/abdullahrather/doorline/server/internal/mail"
	"github.com/abdullahrather/doorline/server/internal/queue"
	"github.com/abdullahrather/doorline/server/internal/ratelimit"
	"github.com/abdullahrather/doorline/server/internal/tickets"
	"github.com/abdullahrather/doorline/server/migrations"
)

// These tests run against a real PostgreSQL and Redis: TEST_DATABASE_URL and TEST_REDIS_URL.
// Locally they are skipped without them; in CI they must be set.

type outbox struct {
	mu   sync.Mutex
	sent []mail.Message
	// hold, when set, keeps every send waiting until it is closed: a slow mail server.
	hold chan struct{}
}

func (o *outbox) Send(_ context.Context, m mail.Message) error {
	if o.hold != nil {
		<-o.hold
	}
	o.mu.Lock()
	defer o.mu.Unlock()
	o.sent = append(o.sent, m)
	return nil
}

func (o *outbox) to(address string) []mail.Message {
	o.mu.Lock()
	defer o.mu.Unlock()
	var found []mail.Message
	for _, m := range o.sent {
		if m.To == address {
			found = append(found, m)
		}
	}
	return found
}

var tokenInLink = regexp.MustCompile(`token=([A-Za-z0-9_-]+)`)

// linkToken is the token in the last email sent to address.
func (o *outbox) linkToken(t *testing.T, address string) string {
	t.Helper()
	messages := o.to(address)
	if len(messages) == 0 {
		t.Fatalf("no email to %s", address)
	}
	match := tokenInLink.FindStringSubmatch(messages[len(messages)-1].Body)
	if match == nil {
		t.Fatalf("no link in the email to %s", address)
	}
	return match[1]
}

type testAPI struct {
	t       *testing.T
	server  *Server
	handler http.Handler
	pool    *pgxpool.Pool
	mail    *outbox
}

func newTestAPI(t *testing.T) *testAPI {
	t.Helper()
	dbURL, redisURL := os.Getenv("TEST_DATABASE_URL"), os.Getenv("TEST_REDIS_URL")
	if dbURL == "" || redisURL == "" {
		if os.Getenv("CI") != "" {
			t.Fatal("TEST_DATABASE_URL and TEST_REDIS_URL must be set in CI")
		}
		t.Skip("TEST_DATABASE_URL and TEST_REDIS_URL are not set")
	}
	ctx := context.Background()
	pool, err := pgxpool.New(ctx, dbURL)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(pool.Close)
	if err := migrations.Up(ctx, pool); err != nil {
		t.Fatal(err)
	}
	if _, err := pool.Exec(ctx, "TRUNCATE users, sessions, email_tokens, organisations, stripe_events CASCADE"); err != nil {
		t.Fatal(err)
	}
	opts, err := redis.ParseURL(redisURL)
	if err != nil {
		t.Fatal(err)
	}
	rdb := redis.NewClient(opts)
	t.Cleanup(func() { _ = rdb.Close() })
	if err := rdb.FlushDB(ctx).Err(); err != nil {
		t.Fatal(err)
	}

	keys, err := tickets.NewKeys(bytes.Repeat([]byte{1}, tickets.SecretSize))
	if err != nil {
		t.Fatal(err)
	}
	box := &outbox{}
	s := &Server{
		TicketKeys:   keys,
		DB:           pool,
		Redis:        fakePinger{}, // the health check has its own test
		Mail:         box,
		AccountLimit: ratelimit.Limiter{Redis: rdb, Limit: 50, Window: 15 * time.Minute},
		LoginLimit:   ratelimit.Limiter{Redis: rdb, Limit: 10, Window: 15 * time.Minute},
		EmailLimit:   ratelimit.Limiter{Redis: rdb, Limit: 5, Window: time.Hour},
		OrderLimit:   ratelimit.Limiter{Redis: rdb, Limit: 10, Window: 15 * time.Minute},
		QueueLimit:   ratelimit.Limiter{Redis: rdb, Limit: 30, Window: time.Minute},
		AILimit:      ratelimit.Limiter{Redis: rdb, Limit: 3, Window: time.Hour},

		VisitorAILimit: ratelimit.Limiter{Redis: rdb, Limit: 3, Window: time.Hour},
		EventAILimit:   ratelimit.Limiter{Redis: rdb, Limit: 5, Window: time.Hour},
		Live:           live.Hub{Redis: rdb},
		Queue:          queue.Room{Redis: rdb, ProofBits: 6, PassFor: 15 * time.Minute},
		WebURL:         "http://web.test",
		Log:            slog.New(slog.NewTextHandler(io.Discard, nil)),
	}
	return &testAPI{t: t, server: s, handler: s.Handler(), pool: pool, mail: box}
}

// call sends a JSON request and returns the status and the decoded body.
func (a *testAPI) call(method, path, token string, body any) (int, map[string]any) {
	a.t.Helper()
	status, raw := a.send(method, path, token, body)
	var decoded map[string]any
	_ = json.Unmarshal(raw, &decoded)
	return status, decoded
}

// send sends a JSON request and returns the status and the body.
func (a *testAPI) send(method, path, token string, body any) (int, []byte) {
	a.t.Helper()
	var reader io.Reader
	if body != nil {
		raw, _ := json.Marshal(body)
		reader = bytes.NewReader(raw)
	}
	req := httptest.NewRequest(method, path, reader)
	req.Header.Set("Content-Type", "application/json")
	if token != "" {
		req.Header.Set("Authorization", "Bearer "+token)
	}
	rec := httptest.NewRecorder()
	a.handler.ServeHTTP(rec, req)
	a.server.WaitForMail()
	return rec.Code, rec.Body.Bytes()
}

func (a *testAPI) expect(method, path, token string, body any, want int) map[string]any {
	a.t.Helper()
	status, decoded := a.call(method, path, token, body)
	if status != want {
		a.t.Fatalf("%s %s: status %d, want %d (%v)", method, path, status, want, decoded)
	}
	return decoded
}

// signUpVerified makes a confirmed account and returns a signed-in token.
func (a *testAPI) signUpVerified(email, password string) string {
	a.t.Helper()
	a.expect("POST", "/auth/signup", "", map[string]any{"email": email, "password": password, "name": "Mira", "locale": "en"}, 202)
	a.expect("POST", "/auth/verify-email", "", map[string]any{"token": a.mail.linkToken(a.t, email)}, 204)
	session := a.expect("POST", "/auth/login", "", map[string]any{"email": email, "password": password}, 200)
	return session["token"].(string)
}

func TestSignUpConfirmAndSignIn(t *testing.T) {
	a := newTestAPI(t)
	a.expect("POST", "/auth/signup", "", map[string]any{"email": "  Mira@Example.com ", "password": "long enough pw", "name": " Mira ", "locale": "de"}, 202)

	// Not confirmed yet: no sign-in.
	body := a.expect("POST", "/auth/login", "", map[string]any{"email": "mira@example.com", "password": "long enough pw"}, 403)
	if body["code"] != "email_not_verified" {
		t.Fatalf("code = %v", body["code"])
	}

	sent := a.mail.to("mira@example.com")
	if len(sent) != 1 || sent[0].Subject != "Bestätigen Sie Ihre E-Mail-Adresse" {
		t.Fatalf("confirmation email in German expected, got %+v", sent)
	}
	if !strings.Contains(sent[0].Body, "http://web.test/de/verify-email?token=") {
		t.Fatalf("the link should open the German website: %s", sent[0].Body)
	}
	token := a.mail.linkToken(t, "mira@example.com")
	a.expect("POST", "/auth/verify-email", "", map[string]any{"token": token}, 204)
	// A link works once.
	a.expect("POST", "/auth/verify-email", "", map[string]any{"token": token}, 400)

	session := a.expect("POST", "/auth/login", "", map[string]any{"email": "MIRA@example.com", "password": "long enough pw", "device_name": "Pixel 9"}, 200)
	me := a.expect("GET", "/me", session["token"].(string), nil, 200)
	if me["email"] != "mira@example.com" || me["name"] != "Mira" || me["locale"] != "de" || me["email_verified"] != true {
		t.Fatalf("me = %v", me)
	}

	a.expect("POST", "/auth/logout", session["token"].(string), nil, 204)
	a.expect("GET", "/me", session["token"].(string), nil, 401)
}

func TestSignUpTellsNobodyWhetherAnAccountExists(t *testing.T) {
	a := newTestAPI(t)
	token := a.signUpVerified("mira@example.com", "first password")

	a.expect("POST", "/auth/signup", "", map[string]any{"email": "mira@example.com", "password": "second password", "name": "Someone", "locale": "en"}, 202)

	sent := a.mail.to("mira@example.com")
	if last := sent[len(sent)-1]; last.Subject != "You already have a Doorline account" {
		t.Fatalf("last email = %q", last.Subject)
	}
	// The account is unchanged: the old password still works, the session too.
	a.expect("GET", "/me", token, nil, 200)
	a.expect("POST", "/auth/login", "", map[string]any{"email": "mira@example.com", "password": "second password"}, 401)
	a.expect("POST", "/auth/login", "", map[string]any{"email": "mira@example.com", "password": "first password"}, 200)
}

func TestSignUpChecksEachField(t *testing.T) {
	a := newTestAPI(t)
	body := a.expect("POST", "/auth/signup", "", map[string]any{"email": "not-an-address", "password": "short", "name": " ", "locale": "fr"}, 422)
	fields := body["fields"].(map[string]any)
	want := map[string]string{"email": "invalid", "password": "too_short", "name": "required", "locale": "invalid"}
	for field, reason := range want {
		if fields[field] != reason {
			t.Errorf("%s = %v, want %s", field, fields[field], reason)
		}
	}
	a.expect("POST", "/auth/signup", "", map[string]any{"email": "a@b", "password": "long enough pw", "name": "A", "locale": "en"}, 422)
	if len(a.mail.sent) != 0 {
		t.Fatal("an email was sent for an invalid sign-up")
	}
}

func TestSignInRefusesWrongDetailsAndSlowsGuessing(t *testing.T) {
	a := newTestAPI(t)
	a.signUpVerified("mira@example.com", "right password")

	for _, attempt := range []map[string]any{
		{"email": "mira@example.com", "password": "wrong password"},
		{"email": "nobody@example.com", "password": "right password"},
	} {
		body := a.expect("POST", "/auth/login", "", attempt, 401)
		if body["code"] != "invalid_credentials" {
			t.Fatalf("code = %v", body["code"])
		}
	}
	// signUpVerified signed in once and one wrong try was made; eight more fill the limit of ten.
	for range 8 {
		a.expect("POST", "/auth/login", "", map[string]any{"email": "mira@example.com", "password": "wrong password"}, 401)
	}
	a.expect("POST", "/auth/login", "", map[string]any{"email": "mira@example.com", "password": "right password"}, 429)
}

func TestAccountTriesAreLimitedPerNetworkAddress(t *testing.T) {
	routes := map[string]map[string]any{
		"/auth/signup":              {"password": "long enough pw", "name": "Mira", "locale": "en"},
		"/auth/login":               {"password": "a common password"},
		"/auth/resend-verification": {},
		"/auth/forgot-password":     {},
		"/auth/reset-password":      {"token": "unknown", "password": "long enough pw"},
	}
	for path, body := range routes {
		t.Run(path, func(t *testing.T) {
			a := newTestAPI(t)
			a.server.AccountLimit.Limit = 3
			from := func(address string, try int) int {
				if path != "/auth/reset-password" {
					body["email"] = fmt.Sprintf("someone-%d@example.com", try) // another account each time
				}
				raw, _ := json.Marshal(body)
				r := httptest.NewRequest("POST", path, bytes.NewReader(raw))
				r.Header.Set("Content-Type", "application/json")
				r.RemoteAddr = address + ":5000"
				rec := httptest.NewRecorder()
				a.handler.ServeHTTP(rec, r)
				a.server.WaitForMail()
				return rec.Code
			}
			for try := range 3 {
				if status := from("203.0.113.7", try); status == 429 {
					t.Fatalf("try %d was refused", try+1)
				}
			}
			if status := from("203.0.113.7", 3); status != 429 {
				t.Fatalf("the fourth try from one address: status %d, want 429", status)
			}
			if status := from("203.0.113.8", 4); status == 429 {
				t.Fatal("another address was refused too")
			}
		})
	}
}

func TestExpiredLinksDontWork(t *testing.T) {
	a := newTestAPI(t)
	a.expect("POST", "/auth/signup", "", map[string]any{"email": "mira@example.com", "password": "long enough pw", "name": "Mira", "locale": "en"}, 202)
	if _, err := a.pool.Exec(context.Background(), "UPDATE email_tokens SET expires_at = now() - interval '1 second'"); err != nil {
		t.Fatal(err)
	}
	a.expect("POST", "/auth/verify-email", "", map[string]any{"token": a.mail.linkToken(t, "mira@example.com")}, 400)

	// A new link replaces the old one.
	a.expect("POST", "/auth/resend-verification", "", map[string]any{"email": "mira@example.com"}, 202)
	a.expect("POST", "/auth/verify-email", "", map[string]any{"token": a.mail.linkToken(t, "mira@example.com")}, 204)
}

func TestPasswordResetSignsOutEveryDevice(t *testing.T) {
	a := newTestAPI(t)
	token := a.signUpVerified("mira@example.com", "old password")

	a.expect("POST", "/auth/forgot-password", "", map[string]any{"email": "nobody@example.com"}, 202)
	if len(a.mail.to("nobody@example.com")) != 0 {
		t.Fatal("an email went to an address with no account")
	}

	a.expect("POST", "/auth/forgot-password", "", map[string]any{"email": "mira@example.com"}, 202)
	reset := a.mail.linkToken(t, "mira@example.com")
	a.expect("POST", "/auth/reset-password", "", map[string]any{"token": reset, "password": "short"}, 422)
	a.expect("POST", "/auth/reset-password", "", map[string]any{"token": reset, "password": "new password!"}, 204)
	a.expect("POST", "/auth/reset-password", "", map[string]any{"token": reset, "password": "another password"}, 400)

	a.expect("GET", "/me", token, nil, 401)
	a.expect("POST", "/auth/login", "", map[string]any{"email": "mira@example.com", "password": "old password"}, 401)
	a.expect("POST", "/auth/login", "", map[string]any{"email": "mira@example.com", "password": "new password!"}, 200)
}

func TestEmailsAskedForAreLimited(t *testing.T) {
	a := newTestAPI(t)
	a.expect("POST", "/auth/signup", "", map[string]any{"email": "mira@example.com", "password": "long enough pw", "name": "Mira", "locale": "en"}, 202)
	// The sign-up's email was the first of five.
	for range 4 {
		a.expect("POST", "/auth/resend-verification", "", map[string]any{"email": "mira@example.com"}, 202)
	}
	a.expect("POST", "/auth/resend-verification", "", map[string]any{"email": "mira@example.com"}, 429)
	a.expect("POST", "/auth/forgot-password", "", map[string]any{"email": "mira@example.com"}, 429)
}

func TestSignedInRoutesNeedAToken(t *testing.T) {
	a := newTestAPI(t)
	for _, route := range []struct{ method, path string }{{"GET", "/me"}, {"POST", "/auth/logout"}} {
		for _, token := range []string{"", "made-up-token"} {
			body := a.expect(route.method, route.path, token, nil, 401)
			if body["code"] != "unauthenticated" {
				t.Fatalf("%s %s: code = %v", route.method, route.path, body["code"])
			}
		}
	}
}

// failingDB fails one named query, inside transactions too, as a dropped connection would.
type failingDB struct {
	*pgxpool.Pool
	query string
}

func (f failingDB) Exec(ctx context.Context, sql string, args ...any) (pgconn.CommandTag, error) {
	if strings.Contains(sql, "-- name: "+f.query+" ") {
		return pgconn.CommandTag{}, errors.New("connection lost")
	}
	return f.Pool.Exec(ctx, sql, args...)
}

func (f failingDB) Begin(ctx context.Context) (pgx.Tx, error) {
	tx, err := f.Pool.Begin(ctx)
	return failingTx{Tx: tx, query: f.query}, err
}

type failingTx struct {
	pgx.Tx
	query string
}

func (f failingTx) Exec(ctx context.Context, sql string, args ...any) (pgconn.CommandTag, error) {
	if strings.Contains(sql, "-- name: "+f.query+" ") {
		return pgconn.CommandTag{}, errors.New("connection lost")
	}
	return f.Tx.Exec(ctx, sql, args...)
}

func TestAFailedConfirmationKeepsTheLink(t *testing.T) {
	a := newTestAPI(t)
	a.expect("POST", "/auth/signup", "", map[string]any{"email": "mira@example.com", "password": "long enough pw", "name": "Mira", "locale": "en"}, 202)
	token := a.mail.linkToken(t, "mira@example.com")

	working := a.handler
	a.server.DB = failingDB{Pool: a.pool, query: "MarkEmailVerified"}
	a.handler = a.server.Handler()
	a.expect("POST", "/auth/verify-email", "", map[string]any{"token": token}, 500)

	a.server.DB = a.pool
	a.handler = working
	a.expect("POST", "/auth/verify-email", "", map[string]any{"token": token}, 204)
}

func TestASlowMailServerDoesntShowWhichAddressesHaveAccounts(t *testing.T) {
	a := newTestAPI(t)
	a.expect("POST", "/auth/signup", "", map[string]any{"email": "mira@example.com", "password": "long enough pw", "name": "Mira", "locale": "en"}, 202)

	a.mail.hold = make(chan struct{})
	for _, email := range []string{"mira@example.com", "nobody@example.com"} {
		answered := make(chan int, 1)
		go func() {
			req := httptest.NewRequest("POST", "/auth/forgot-password", strings.NewReader(`{"email":"`+email+`"}`))
			req.Header.Set("Content-Type", "application/json")
			rec := httptest.NewRecorder()
			a.handler.ServeHTTP(rec, req)
			answered <- rec.Code
		}()
		select {
		case status := <-answered:
			if status != 202 {
				t.Fatalf("%s: status %d", email, status)
			}
		case <-time.After(2 * time.Second):
			close(a.mail.hold)
			t.Fatalf("%s: the answer waited for the mail server", email)
		}
	}
	close(a.mail.hold)
	a.server.WaitForMail()
	if len(a.mail.to("mira@example.com")) != 2 || len(a.mail.to("nobody@example.com")) != 0 {
		t.Fatal("the reset email should go only to the account")
	}
}

func TestLargeBodiesAreRefused(t *testing.T) {
	a := newTestAPI(t)
	body := a.expect("POST", "/auth/login", "", map[string]any{"email": "mira@example.com", "password": strings.Repeat("x", 2<<20)}, 413)
	if body["code"] != "too_large" {
		t.Fatalf("code = %v", body["code"])
	}
}
