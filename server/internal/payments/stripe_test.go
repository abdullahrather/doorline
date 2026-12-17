package payments

import (
	"context"
	"io"
	"net/http"
	"net/http/httptest"
	"net/url"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/stripe/stripe-go/v87/webhook"
)

type request struct {
	path, key, idempotency string
	form                   url.Values
}

// fakeStripe answers like Stripe's API with body and records each request.
func fakeStripe(t *testing.T, body string) (*Stripe, *[]request) {
	t.Helper()
	var got []request
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		raw, _ := io.ReadAll(r.Body)
		form, _ := url.ParseQuery(string(raw))
		got = append(got, request{r.Method + " " + r.URL.Path, r.Header.Get("Authorization"), r.Header.Get("Idempotency-Key"), form})
		w.Header().Set("Content-Type", "application/json")
		_, _ = io.WriteString(w, body)
	}))
	t.Cleanup(server.Close)
	return NewStripe("sk_test_fake", "whsec_test", server.URL), &got
}

func TestStartAsksForTheAmountOnceAnOrder(t *testing.T) {
	s, got := fakeStripe(t, `{"id": "pi_123", "object": "payment_intent", "client_secret": "pi_123_secret_abc"}`)
	order := uuid.New()
	id, secret, err := s.Start(context.Background(), order, 5000, "EUR")
	if err != nil || id != "pi_123" || secret != "pi_123_secret_abc" {
		t.Fatalf("Start = %q, %q, %v", id, secret, err)
	}
	r := (*got)[0]
	want := map[string]string{"amount": "5000", "currency": "eur", "automatic_payment_methods[enabled]": "true", "metadata[order_id]": order.String()}
	for name, value := range want {
		if r.form.Get(name) != value {
			t.Errorf("%s = %q, want %q", name, r.form.Get(name), value)
		}
	}
	if r.path != "POST /v1/payment_intents" || r.key != "Bearer sk_test_fake" || r.idempotency != "order-"+order.String() {
		t.Fatalf("request = %+v", r)
	}
}

func TestRefundIsAskedForOnce(t *testing.T) {
	s, got := fakeStripe(t, `{"id": "re_1", "object": "refund"}`)
	if err := s.Refund(context.Background(), "pi_123", 1500, "refund-key"); err != nil {
		t.Fatal(err)
	}
	r := (*got)[0]
	if r.path != "POST /v1/refunds" || r.form.Get("payment_intent") != "pi_123" || r.form.Get("amount") != "1500" || r.idempotency != "refund-key" {
		t.Fatalf("request = %+v", r)
	}
}

func TestARefusedPaymentIsAnError(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusBadRequest)
		_, _ = io.WriteString(w, `{"error": {"type": "invalid_request_error", "message": "Amount must be at least 50 cents"}}`)
	}))
	defer server.Close()
	if _, _, err := NewStripe("sk_test_fake", "", server.URL).Start(context.Background(), uuid.New(), 10, "EUR"); err == nil {
		t.Fatal("a refused payment intent gave no error")
	}
}

func signed(payload, secret string, at time.Time) (string, []byte) {
	p := webhook.GenerateTestSignedPayload(&webhook.UnsignedPayload{Payload: []byte(payload), Secret: secret, Timestamp: at})
	return p.Header, p.Payload
}

func TestEventsNeedStripesSignature(t *testing.T) {
	s := NewStripe("sk_test_fake", "whsec_test", "")
	body := `{"id": "evt_1", "object": "event", "api_version": "2020-08-27", "type": "payment_intent.succeeded", "data": {"object": {"id": "pi_123", "object": "payment_intent"}}}`

	header, payload := signed(body, "whsec_test", time.Now())
	id, kind, intent, err := s.Event(payload, header)
	if err != nil || id != "evt_1" || kind != "payment_intent.succeeded" || intent != "pi_123" {
		t.Fatalf("Event = %q, %q, %q, %v", id, kind, intent, err)
	}

	for name, call := range map[string]func() (string, []byte){
		"another secret": func() (string, []byte) { return signed(body, "whsec_other", time.Now()) },
		"an old call":    func() (string, []byte) { return signed(body, "whsec_test", time.Now().Add(-time.Hour)) },
		"a changed body": func() (string, []byte) {
			h, _ := signed(body, "whsec_test", time.Now())
			return h, []byte(`{"id": "evt_1", "type": "payment_intent.succeeded", "data": {"object": {"id": "pi_999"}}}`)
		},
		"no signature": func() (string, []byte) { return "", []byte(body) },
	} {
		header, payload := call()
		if _, _, _, err := s.Event(payload, header); err == nil {
			t.Errorf("%s was accepted", name)
		}
	}
}
