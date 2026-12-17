package httpapi

import (
	"context"
	"strings"
	"testing"
	"time"
)

func TestTaxOn(t *testing.T) {
	for _, c := range []struct {
		amount   int64
		rate     int32
		included bool
		want     int64
	}{
		{5000, 70_000, true, 327},  // 5000 × 7/107 = 327.1
		{1190, 190_000, true, 190}, // exactly 19 % of 1000
		{4000, 70_000, true, 262},  // 261.7
		{2000, 88_750, false, 178}, // 177.5 rounds up
		{2000, 88_750, true, 163},  // 163.05
		{9999, 0, true, 0},
		{0, 190_000, false, 0},
		{1_000_000_000, 500_000, true, 333_333_333},
	} {
		if got := taxOn(c.amount, c.rate, c.included); got != c.want {
			t.Errorf("taxOn(%d, %d, %v) = %d, want %d", c.amount, c.rate, c.included, got, c.want)
		}
	}
}

func TestTaxLine(t *testing.T) {
	for _, c := range []struct {
		country      string
		rate         int32
		included, de bool
		want         string
	}{
		{"DE", 70_000, true, false, "Includes VAT 7%"},
		{"DE", 70_000, true, true, "Enthält 7 % MwSt."},
		{"US", 88_750, false, false, "Sales tax 8.875%"},
		{"US", 88_750, false, true, "Steuer 8,875 %"},
		{"CA", 130_000, false, false, "Tax 13%"},
		{"AU", 100_000, true, false, "Includes GST 10%"},
	} {
		if got := taxLine(c.country, c.rate, c.included, c.de); got != c.want {
			t.Errorf("taxLine(%s, %d, %v, %v) = %q, want %q", c.country, c.rate, c.included, c.de, got, c.want)
		}
	}
}

// setTax changes an event's tax rate through the API, with the rest of the event as it is.
func (a *testAPI) setTax(e saleEvent, ratePpm int, want int) map[string]any {
	a.t.Helper()
	path := e.base + "/events/" + e.id
	ev := a.expect("GET", path, e.owner, nil, 200)
	return a.expect("PUT", path, e.owner, map[string]any{
		"venue_id": ev["venue_id"], "name": ev["name"], "description": ev["description"], "starts_at": ev["starts_at"],
		"ends_at": ev["ends_at"], "time_zone": ev["time_zone"], "currency": ev["currency"], "tax_rate_ppm": ratePpm,
	}, want)
}

func TestTaxIncludedInPrices(t *testing.T) {
	a := newTestAPI(t)
	e := a.publishedEvent(map[string]any{"name": "Standing", "price_minor": 2500, "quantity": 20, "max_per_order": 4})
	for _, rate := range []int{-1, 500_001} {
		if body := a.setTax(e, rate, 422); body["fields"].(map[string]any)["tax_rate_ppm"] != "out_of_range" {
			t.Fatalf("%d: body = %v", rate, body)
		}
	}
	if got := a.setTax(e, 70_000, 200); got["tax_rate_ppm"] != float64(70_000) {
		t.Fatalf("event = %v", got)
	}
	if got := a.expect("GET", "/public/events/"+e.slug, "", nil, 200); got["tax_rate_ppm"] != float64(70_000) || got["tax_included"] != true {
		t.Fatalf("public event = %v", got)
	}

	// In Germany the prices include the tax: the total stays, and the order says how much of it is tax.
	path := "/public/events/" + e.slug + "/orders"
	got := a.expect("POST", path, "", order("ada@example.com", e.types["Standing"], 2), 201)["order"].(map[string]any)
	if got["total_minor"] != float64(5000) || got["tax_minor"] != float64(327) || got["tax_included"] != true || got["tax_rate_ppm"] != float64(70_000) {
		t.Fatalf("order = %v", got)
	}
	// After a promo code, the tax is of what is paid.
	a.promoCode(e, map[string]any{"code": "TWENTY", "percent_off": 20})
	got = a.expect("POST", path, "", orderWithCode("bea@example.com", "TWENTY", e.types["Standing"], 2), 201)["order"].(map[string]any)
	if got["total_minor"] != float64(4000) || got["tax_minor"] != float64(262) {
		t.Fatalf("order = %v", got)
	}
	// An order keeps its tax when the rate changes later.
	a.setTax(e, 190_000, 200)
	var rate int
	if err := a.pool.QueryRow(context.Background(), "SELECT tax_rate_ppm FROM orders WHERE email = 'ada@example.com'").Scan(&rate); err != nil || rate != 70_000 {
		t.Fatalf("rate = %d, %v", rate, err)
	}
}

func TestTaxAddedInTheUS(t *testing.T) {
	a := newTestAPI(t)
	stripe := &fakePayments{}
	a.server.Payments = stripe
	owner := a.signUpVerified("owner@example.com", "owner password")
	base := "/organisations/" + a.createOrganisation(owner, "Night Owl Concerts")
	venue := a.expect("POST", base+"/venues", owner, map[string]any{"name": "Pier 9", "address": "1 Pier", "city": "New York", "country": "US"}, 201)["id"]
	starts := time.Now().Add(30 * 24 * time.Hour).UTC().Truncate(time.Second)
	ev := a.expect("POST", base+"/events", owner, map[string]any{
		"venue_id": venue, "name": "Harbor Jazz", "starts_at": starts, "ends_at": starts.Add(3 * time.Hour),
		"time_zone": "America/New_York", "currency": "USD", "tax_rate_ppm": 88_750,
	}, 201)
	id, slug := ev["id"].(string), ev["slug"].(string)
	seat := a.expect("POST", base+"/events/"+id+"/ticket-types", owner, map[string]any{"name": "Seat", "price_minor": 2000, "quantity": 5, "max_per_order": 2}, 201)["id"]
	a.expect("POST", base+"/events/"+id+"/publish", owner, nil, 200)
	if got := a.expect("GET", "/public/events/"+slug, "", nil, 200); got["tax_included"] != false {
		t.Fatalf("public event = %v", got)
	}

	// The tax comes on top, and the buyer pays it.
	body := order("ada@example.com", seat, 1)
	body["locale"] = "en"
	created := a.expect("POST", "/public/events/"+slug+"/orders", "", body, 201)
	got := created["order"].(map[string]any)
	if got["total_minor"] != float64(2178) || got["tax_minor"] != float64(178) || got["tax_included"] != false || got["event"].(map[string]any)["country"] != "US" {
		t.Fatalf("order = %v", got)
	}
	orderID := got["id"].(string)
	a.expect("POST", "/public/orders/"+created["token"].(string)+"/payment", "", nil, 200)
	for id, amount := range stripe.started {
		if id.String() == orderID && amount != 2178 {
			t.Fatalf("Stripe was asked for %d", amount)
		}
	}
	a.webhook("signed", "evt_us", "payment_intent.succeeded", "pi_"+orderID)
	sent := a.mail.to("ada@example.com")
	if len(sent) != 1 || !strings.Contains(sent[0].Body, "Sales tax 8.875%: 1.78 USD") || !strings.Contains(sent[0].Body, "Total: 21.78 USD") {
		t.Fatalf("sent = %+v", sent)
	}
}
