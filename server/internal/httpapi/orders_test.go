package httpapi

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"net/http/httptest"
	"net/netip"
	"sync"
	"testing"
	"time"

	"github.com/google/uuid"
)

// saleEvent is a published event starting in 30 days, with its ticket types' IDs by name.
type saleEvent struct {
	base, id, slug, owner string
	types                 map[string]string
}

// publishedEvent creates an event with these ticket types and publishes it.
func (a *testAPI) publishedEvent(ticketTypes ...map[string]any) saleEvent {
	a.t.Helper()
	owner := a.signUpVerified("owner@example.com", "owner password")
	base := "/organisations/" + a.createOrganisation(owner, "Night Owl Concerts")
	venue := a.expect("POST", base+"/venues", owner, map[string]any{"name": "Harbour Hall", "address": "Kai 1", "city": "Hamburg", "country": "DE"}, 201)["id"].(string)
	starts := time.Now().Add(30 * 24 * time.Hour).UTC().Truncate(time.Second)
	created := a.expect("POST", base+"/events", owner, map[string]any{
		"venue_id": venue, "name": "Summer Jazz", "starts_at": starts, "ends_at": starts.Add(3 * time.Hour), "time_zone": "Europe/Berlin", "currency": "EUR",
	}, 201)
	e := saleEvent{base: base, id: created["id"].(string), slug: created["slug"].(string), owner: owner, types: map[string]string{}}
	for _, t := range ticketTypes {
		e.types[t["name"].(string)] = a.expect("POST", base+"/events/"+e.id+"/ticket-types", owner, t, 201)["id"].(string)
	}
	a.expect("POST", base+"/events/"+e.id+"/publish", owner, nil, 200)
	return e
}

func order(email string, items ...any) map[string]any {
	lines := []map[string]any{}
	for i := 0; i < len(items); i += 2 {
		lines = append(lines, map[string]any{"ticket_type_id": items[i], "quantity": items[i+1]})
	}
	return map[string]any{"email": email, "name": "Ada Buyer", "locale": "de", "items": lines}
}

// statuses is each ticket type's sales status on the public page, by name.
func (a *testAPI) statuses(slug string) map[string]any {
	a.t.Helper()
	out := map[string]any{}
	for _, t := range a.expect("GET", "/public/events/"+slug, "", nil, 200)["ticket_types"].([]any) {
		t := t.(map[string]any)
		out[t["name"].(string)] = t["sales_status"]
	}
	return out
}

func TestOrdersHoldTicketsUntilTheyExpire(t *testing.T) {
	a := newTestAPI(t)
	e := a.publishedEvent(
		map[string]any{"name": "Standing", "price_minor": 2500, "quantity": 3, "max_per_order": 2},
		map[string]any{"name": "Guest list", "price_minor": 0, "quantity": 5, "max_per_order": 2},
		map[string]any{"name": "Late entry", "price_minor": 1500, "quantity": 10, "max_per_order": 2, "sales_start": time.Now().Add(24 * time.Hour)},
	)
	standing, guest, late := e.types["Standing"], e.types["Guest list"], e.types["Late entry"]
	path := "/public/events/" + e.slug + "/orders"

	body := a.expect("POST", path, "", map[string]any{"email": "not an address", "name": "Ada\nBuyer", "items": []any{}}, 422)
	for name, reason := range map[string]string{"email": "invalid", "name": "invalid", "items": "required"} {
		if field(body, name) != reason {
			t.Errorf("%s = %v, want %s", name, field(body, name), reason)
		}
	}
	if body = a.expect("POST", path, "", order("ada@example.com", standing, 1, standing, 1), 422); field(body, "items") != "invalid" {
		t.Fatalf("the same ticket type twice: %v", body)
	}
	unknown := uuid.NewString()
	body = a.expect("POST", path, "", order("ada@example.com", standing, 3, late, 1, unknown, 1), 422)
	for id, reason := range map[string]string{standing: "out_of_range", late: "not_on_sale", unknown: "not_found"} {
		if field(body, id) != reason {
			t.Errorf("%s = %v, want %s", id, field(body, id), reason)
		}
	}

	created := a.expect("POST", path, "", order(" Ada@Example.com ", standing, 2), 201)
	first, token := created["order"].(map[string]any), created["token"].(string)
	expires, _ := time.Parse(time.RFC3339, first["expires_at"].(string))
	if first["status"] != "pending" || first["total_minor"] != float64(5000) || first["email"] != "ada@example.com" || time.Until(expires) < 9*time.Minute || time.Until(expires) > 10*time.Minute {
		t.Fatalf("order = %v", first)
	}
	got := a.expect("GET", "/public/orders/"+token, "", nil, 200)
	items := got["items"].([]any)
	if got["id"] != first["id"] || len(items) != 1 || items[0].(map[string]any)["name"] != "Standing" || got["event"].(map[string]any)["slug"] != e.slug {
		t.Fatalf("got = %v", got)
	}

	// One standing ticket is left while the first order holds two.
	if body = a.expect("POST", path, "", order("bea@example.com", standing, 2), 422); field(body, standing) != "not_enough" {
		t.Fatalf("body = %v", body)
	}
	a.expect("POST", path, "", order("bea@example.com", standing, 1), 201)
	if s := a.statuses(e.slug); s["Standing"] != "sold_out" || s["Guest list"] != "on_sale" || s["Late entry"] != "not_started" {
		t.Fatalf("statuses = %v", s)
	}

	// When the first hold runs out, its tickets are on sale again.
	if _, err := a.pool.Exec(context.Background(), "UPDATE orders SET expires_at = now() - interval '1 second' WHERE id = $1", first["id"]); err != nil {
		t.Fatal(err)
	}
	if s := a.statuses(e.slug); s["Standing"] != "on_sale" {
		t.Fatalf("statuses = %v", s)
	}
	if got = a.expect("GET", "/public/orders/"+token, "", nil, 200); got["status"] != "expired" {
		t.Fatalf("got = %v", got)
	}
	a.expect("POST", path, "", order("cem@example.com", standing, 2), 201)

	// Free tickets need no payment, so the order is final at once.
	if free := a.expect("POST", path, "", order("dan@example.com", guest, 2), 201)["order"].(map[string]any); free["status"] != "confirmed" || free["total_minor"] != float64(0) {
		t.Fatalf("free = %v", free)
	}

	// A ticket type that orders include stays.
	if body = a.expect("DELETE", e.base+"/events/"+e.id+"/ticket-types/"+standing, e.owner, nil, 409); errorCode(body) != "has_orders" {
		t.Fatalf("body = %v", body)
	}
	a.expect("DELETE", e.base+"/events/"+e.id+"/ticket-types/"+late, e.owner, nil, 204)

	a.expect("POST", "/public/events/no-such-event/orders", "", order("ada@example.com", standing, 1), 404)
	a.expect("GET", "/public/orders/no-such-token", "", nil, 404)
}

func TestTheLastTicketIsSoldOnce(t *testing.T) {
	a := newTestAPI(t)
	e := a.publishedEvent(map[string]any{"name": "Front row", "price_minor": 9000, "quantity": 1, "max_per_order": 1})

	// Hold the ticket type, so both orders are under way at once before either can finish.
	ctx := t.Context()
	tx, err := a.pool.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := tx.Exec(ctx, "SELECT 1 FROM ticket_types WHERE id = $1 FOR UPDATE", e.types["Front row"]); err != nil {
		t.Fatal(err)
	}
	var wg sync.WaitGroup
	statuses := make([]int, 2)
	for i := range statuses {
		wg.Go(func() {
			statuses[i], _ = a.send("POST", "/public/events/"+e.slug+"/orders", "", order(fmt.Sprintf("buyer%d@example.com", i), e.types["Front row"], 1))
		})
	}
	time.Sleep(300 * time.Millisecond)
	if err := tx.Commit(ctx); err != nil {
		t.Fatal(err)
	}
	wg.Wait()
	if statuses[0]+statuses[1] != 201+422 || statuses[0] != 201 && statuses[0] != 422 {
		t.Fatalf("statuses = %v, want one 201 and one 422", statuses)
	}
}

func TestOrdersAreLimitedPerCaller(t *testing.T) {
	a := newTestAPI(t)
	// The website's server asks for its visitors and names them in X-Forwarded-For.
	a.server.TrustedProxies = []netip.Prefix{netip.MustParsePrefix("192.0.2.0/24")}
	orderFrom := func(visitor, email string) int {
		raw, _ := json.Marshal(order(email, uuid.NewString(), 1))
		req := httptest.NewRequest("POST", "/public/events/no-such-event/orders", bytes.NewReader(raw))
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("X-Forwarded-For", visitor)
		rec := httptest.NewRecorder()
		a.handler.ServeHTTP(rec, req)
		return rec.Code
	}
	for range 10 {
		if status := orderFrom("203.0.113.7", "ada@example.com"); status != 404 {
			t.Fatalf("status = %d", status)
		}
	}
	if status := orderFrom("203.0.113.7", "bea@example.com"); status != 429 {
		t.Fatalf("the 11th order from one visitor: status = %d", status)
	}
	// Someone else isn't held back, even with the first visitor's email address.
	if status := orderFrom("198.51.100.4", "ada@example.com"); status != 404 {
		t.Fatalf("another visitor: status = %d", status)
	}
}
