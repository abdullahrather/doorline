package httpapi

import (
	"context"
	"encoding/json"
	"errors"
	"net/http/httptest"
	"regexp"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/google/uuid"
)

// fakePayments stands in for Stripe. Webhook calls are JSON with the event's id, type and intent,
// signed with the word "signed"; Stripe's real signatures are tested in package payments.
type fakePayments struct {
	mu           sync.Mutex
	started      map[uuid.UUID]int64
	refunds      []refund
	refuseRefund bool
}

type refund struct {
	intent string
	amount int64
	key    string
}

func (f *fakePayments) Start(_ context.Context, orderID uuid.UUID, amount int64, currency string) (string, string, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	if f.started == nil {
		f.started = map[uuid.UUID]int64{}
	}
	f.started[orderID] = amount
	id := "pi_" + orderID.String()
	return id, id + "_secret_" + currency, nil
}

func (f *fakePayments) ClientSecret(_ context.Context, intentID string) (string, error) {
	return intentID + "_secret_again", nil
}

func (f *fakePayments) Refund(_ context.Context, intentID string, amount int64, key string) error {
	f.mu.Lock()
	defer f.mu.Unlock()
	if f.refuseRefund {
		return errors.New("stripe is down")
	}
	f.refunds = append(f.refunds, refund{intentID, amount, key})
	return nil
}

func (f *fakePayments) Event(payload []byte, signature string) (string, string, string, error) {
	if signature != "signed" {
		return "", "", "", errors.New("no signature")
	}
	var e struct{ ID, Type, Intent string }
	err := json.Unmarshal(payload, &e)
	return e.ID, e.Type, e.Intent, err
}

// webhook sends Stripe's call about an event and returns the status.
func (a *testAPI) webhook(signature, id, kind, intent string) int {
	a.t.Helper()
	body, _ := json.Marshal(map[string]string{"id": id, "type": kind, "intent": intent})
	req := httptest.NewRequest("POST", "/stripe/webhook", strings.NewReader(string(body)))
	req.Header.Set("Stripe-Signature", signature)
	rec := httptest.NewRecorder()
	a.handler.ServeHTTP(rec, req)
	a.server.WaitForMail()
	return rec.Code
}

func (a *testAPI) expire(orderID any) {
	a.t.Helper()
	if _, err := a.pool.Exec(context.Background(), "UPDATE orders SET expires_at = now() - interval '1 second' WHERE id = $1", orderID); err != nil {
		a.t.Fatal(err)
	}
}

func TestPaymentsWithoutStripe(t *testing.T) {
	a := newTestAPI(t)
	e := a.publishedEvent(map[string]any{"name": "Standing", "price_minor": 2500, "quantity": 5, "max_per_order": 2})
	token := a.expect("POST", "/public/events/"+e.slug+"/orders", "", order("ada@example.com", e.types["Standing"], 1), 201)["token"].(string)
	if body := a.expect("POST", "/public/orders/"+token+"/payment", "", nil, 503); errorCode(body) != "payments_unavailable" {
		t.Fatalf("body = %v", body)
	}
	if status := a.webhook("signed", "evt_1", "payment_intent.succeeded", "pi_1"); status != 503 {
		t.Fatalf("webhook status = %d", status)
	}
}

func TestPaidOrdersAreConfirmedByStripe(t *testing.T) {
	a := newTestAPI(t)
	stripe := &fakePayments{}
	a.server.Payments = stripe
	e := a.publishedEvent(
		map[string]any{"name": "Standing", "price_minor": 2500, "quantity": 2, "max_per_order": 2},
		map[string]any{"name": "Guest list", "price_minor": 0, "quantity": 5, "max_per_order": 2},
	)
	path := "/public/events/" + e.slug + "/orders"
	created := a.expect("POST", path, "", order("ada@example.com", e.types["Standing"], 2), 201)
	token, orderID := created["token"].(string), created["order"].(map[string]any)["id"].(string)
	intent := "pi_" + orderID

	if got := a.expect("POST", "/public/orders/"+token+"/payment", "", nil, 200); got["client_secret"] != intent+"_secret_EUR" || stripe.started[uuid.MustParse(orderID)] != 5000 {
		t.Fatalf("payment = %v, started = %v", got, stripe.started)
	}
	// Asking again continues the same payment.
	if got := a.expect("POST", "/public/orders/"+token+"/payment", "", nil, 200); got["client_secret"] != intent+"_secret_again" {
		t.Fatalf("payment = %v", got)
	}

	if status := a.webhook("forged", "evt_1", "payment_intent.succeeded", intent); status != 400 {
		t.Fatalf("a forged call: status %d", status)
	}
	if got := a.expect("GET", "/public/orders/"+token, "", nil, 200); got["status"] != "pending" {
		t.Fatalf("a forged call confirmed the order: %v", got)
	}
	if status := a.webhook("signed", "evt_1", "payment_intent.succeeded", intent); status != 204 {
		t.Fatalf("status = %d", status)
	}
	if got := a.expect("GET", "/public/orders/"+token, "", nil, 200); got["status"] != "confirmed" {
		t.Fatalf("got = %v", got)
	}
	// Stripe sends events again; they change nothing, and confirmed tickets stay taken after the hold.
	if status := a.webhook("signed", "evt_1", "payment_intent.succeeded", intent); status != 204 {
		t.Fatalf("status = %d", status)
	}
	a.expire(orderID)
	if s := a.statuses(e.slug); s["Standing"] != "sold_out" {
		t.Fatalf("statuses = %v", s)
	}
	if body := a.expect("POST", "/public/orders/"+token+"/payment", "", nil, 409); errorCode(body) != "not_payable" {
		t.Fatalf("body = %v", body)
	}

	free := a.expect("POST", path, "", order("bea@example.com", e.types["Guest list"], 1), 201)["token"].(string)
	a.expect("POST", "/public/orders/"+free+"/payment", "", nil, 409)
	a.expect("POST", "/public/orders/no-such-token/payment", "", nil, 404)
	// Payments this server didn't start, and other events, are taken and left alone.
	if status := a.webhook("signed", "evt_2", "payment_intent.succeeded", "pi_from_the_dashboard"); status != 204 {
		t.Fatalf("status = %d", status)
	}
	if status := a.webhook("signed", "evt_3", "charge.refunded", ""); status != 204 {
		t.Fatalf("status = %d", status)
	}
}

func TestLatePaymentsKeepFreeTicketsOrAreRefunded(t *testing.T) {
	a := newTestAPI(t)
	stripe := &fakePayments{}
	a.server.Payments = stripe
	e := a.publishedEvent(map[string]any{"name": "Standing", "price_minor": 2500, "quantity": 4, "max_per_order": 2})
	path := "/public/events/" + e.slug + "/orders"
	pay := func(email string) (token, orderID string) {
		created := a.expect("POST", path, "", order(email, e.types["Standing"], 2), 201)
		token, orderID = created["token"].(string), created["order"].(map[string]any)["id"].(string)
		a.expect("POST", "/public/orders/"+token+"/payment", "", nil, 200)
		return token, orderID
	}

	// Paid after the hold ran out, but nobody took the tickets: the buyer keeps them.
	lateToken, lateID := pay("ada@example.com")
	a.expire(lateID)
	if status := a.webhook("signed", "evt_late", "payment_intent.succeeded", "pi_"+lateID); status != 204 {
		t.Fatalf("status = %d", status)
	}
	if got := a.expect("GET", "/public/orders/"+lateToken, "", nil, 200); got["status"] != "confirmed" || len(stripe.refunds) != 0 {
		t.Fatalf("got = %v, refunds = %v", got, stripe.refunds)
	}

	// Paid after the hold ran out, and the tickets went to someone else: the money goes back.
	_, slowID := pay("bea@example.com")
	a.expire(slowID)
	_, fastID := pay("cem@example.com")
	a.webhook("signed", "evt_fast", "payment_intent.succeeded", "pi_"+fastID)

	stripe.refuseRefund = true
	if status := a.webhook("signed", "evt_slow", "payment_intent.succeeded", "pi_"+slowID); status != 500 {
		t.Fatalf("a failed refund: status %d, want 500 so Stripe calls again", status)
	}
	stripe.refuseRefund = false
	if status := a.webhook("signed", "evt_slow", "payment_intent.succeeded", "pi_"+slowID); status != 204 {
		t.Fatalf("status = %d", status)
	}
	var status string
	if err := a.pool.QueryRow(context.Background(), "SELECT status FROM orders WHERE id = $1", slowID).Scan(&status); err != nil || status != "refunded" {
		t.Fatalf("status = %q, %v", status, err)
	}
	if len(stripe.refunds) != 1 || stripe.refunds[0] != (refund{"pi_" + slowID, 5000, "refund-pi_" + slowID}) {
		t.Fatalf("refunds = %+v", stripe.refunds)
	}
	// One email for the refund, none for the attempt that failed.
	if sent := a.mail.to("bea@example.com"); len(sent) != 1 || sent[0].Subject != "Zahlung für Summer Jazz zurückerstattet" ||
		!strings.Contains(sent[0].Body, "Ihre Zahlung von 50,00 EUR für Summer Jazz") {
		t.Fatalf("sent = %+v", sent)
	}
	if s := a.statuses(e.slug); s["Standing"] != "sold_out" {
		t.Fatalf("the fast buyer's tickets: statuses = %v", s)
	}
}

var orderInLink = regexp.MustCompile(`/(en|de)/orders/([A-Za-z0-9_-]+)`)

func TestReceiptsByEmail(t *testing.T) {
	a := newTestAPI(t)
	a.server.Payments = &fakePayments{}
	e := a.publishedEvent(
		map[string]any{"name": "Standing", "price_minor": 2500, "quantity": 9, "max_per_order": 4},
		map[string]any{"name": "Guest list", "price_minor": 0, "quantity": 5, "max_per_order": 2},
	)
	path := "/public/events/" + e.slug + "/orders"

	// A paid order gets its receipt once Stripe confirms it, in the buyer's language, once.
	created := a.expect("POST", path, "", order("ada@example.com", e.types["Standing"], 2), 201)
	token, orderID := created["token"].(string), created["order"].(map[string]any)["id"].(string)
	a.expect("POST", "/public/orders/"+token+"/payment", "", nil, 200)
	if sent := a.mail.to("ada@example.com"); len(sent) != 0 {
		t.Fatalf("a receipt before the payment: %+v", sent)
	}
	a.webhook("signed", "evt_ada", "payment_intent.succeeded", "pi_"+orderID)
	a.webhook("signed", "evt_ada", "payment_intent.succeeded", "pi_"+orderID)
	sent := a.mail.to("ada@example.com")
	if len(sent) != 1 || sent[0].Subject != "Ihre Tickets für Summer Jazz" {
		t.Fatalf("sent = %+v", sent)
	}
	for _, want := range []string{"Hallo Ada Buyer", "2 × Standing  50,00 EUR", "Gesamt: 50,00 EUR", "Harbour Hall, Kai 1, Hamburg",
		"Bestellung " + strings.ToUpper(orderID[:8]), " Uhr CE"} {
		if !strings.Contains(sent[0].Body, want) {
			t.Errorf("the receipt lacks %q:\n%s", want, sent[0].Body)
		}
	}
	// The receipt's link opens the order, and so does the buyer's first link.
	link := orderInLink.FindStringSubmatch(sent[0].Body)
	if link == nil || link[1] != "de" || link[2] == token {
		t.Fatalf("link = %v", link)
	}
	if got := a.expect("GET", "/public/orders/"+link[2], "", nil, 200); got["id"] != orderID || got["status"] != "confirmed" {
		t.Fatalf("got = %v", got)
	}
	a.expect("GET", "/public/orders/"+token, "", nil, 200)

	// A free order is confirmed at once, and its receipt links with the buyer's own token.
	free := order("bea@example.com", e.types["Guest list"], 1)
	free["locale"] = "en"
	freeToken := a.expect("POST", path, "", free, 201)["token"].(string)
	sent = a.mail.to("bea@example.com")
	if len(sent) != 1 || sent[0].Subject != "Your tickets for Summer Jazz" || !strings.Contains(sent[0].Body, "1 × Guest list  0.00 EUR") {
		t.Fatalf("sent = %+v", sent)
	}
	if link := orderInLink.FindStringSubmatch(sent[0].Body); link == nil || link[1] != "en" || link[2] != freeToken {
		t.Fatalf("link = %v", link)
	}

	// An order nobody pays for gets no email.
	a.expect("POST", path, "", order("cem@example.com", e.types["Standing"], 1), 201)
	if sent := a.mail.to("cem@example.com"); len(sent) != 0 {
		t.Fatalf("sent = %+v", sent)
	}
}

func TestOrderEmailFormats(t *testing.T) {
	for _, c := range []struct {
		minor    int64
		currency string
		de       bool
		want     string
	}{
		{5300, "EUR", false, "53.00 EUR"},
		{5300, "EUR", true, "53,00 EUR"},
		{5, "EUR", false, "0.05 EUR"},
		{0, "GBP", false, "0.00 GBP"},
		{1200, "JPY", false, "1200 JPY"},
		{12345, "KWD", true, "12,345 KWD"},
	} {
		if got := formatMoney(c.minor, c.currency, c.de); got != c.want {
			t.Errorf("formatMoney(%d, %s, %v) = %q, want %q", c.minor, c.currency, c.de, got, c.want)
		}
	}
	at := time.Date(2027, 4, 24, 15, 0, 0, 0, time.UTC)
	if got := formatWhen(at, "Europe/Berlin", false); got != "Saturday 24 April 2027, 17:00 CEST" {
		t.Errorf("en: %q", got)
	}
	if got := formatWhen(at, "Europe/Berlin", true); got != "Samstag, 24. April 2027, 17:00 Uhr CEST" {
		t.Errorf("de: %q", got)
	}
}
