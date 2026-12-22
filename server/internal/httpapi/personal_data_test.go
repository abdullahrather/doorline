package httpapi

import (
	"fmt"
	"strings"
	"testing"
)

const deletion = "/me/deletion"

func (a *testAPI) count(query string, args ...any) (n int) {
	a.t.Helper()
	if err := a.pool.QueryRow(a.t.Context(), "SELECT count(*) FROM "+query, args...).Scan(&n); err != nil {
		a.t.Fatal(err)
	}
	return n
}

func (a *testAPI) run(statement string, args ...any) {
	a.t.Helper()
	if _, err := a.pool.Exec(a.t.Context(), statement, args...); err != nil {
		a.t.Fatal(err)
	}
}

const endEvents = "UPDATE events SET starts_at = now() - interval '3 hours', ends_at = now() - interval '1 hour'"

func TestExportHoldsWhatIsKeptAboutAPersonAndNobodyElse(t *testing.T) {
	a := newTestAPI(t)
	e := a.publishedEvent(map[string]any{"name": "Guest list", "price_minor": 0, "quantity": 10, "max_per_order": 4})
	ada := a.signUpVerified("ada@example.com", "ada's password")
	a.join(e.owner, strings.TrimPrefix(e.base, "/organisations/"), "ada@example.com", ada, "manager")
	token, _ := a.freeOrder(e, "ada@example.com", 2)
	sent := a.orderTickets(token)[0]["id"].(string)
	a.expect("POST", "/public/orders/"+token+"/tickets/"+sent+"/transfer", "", map[string]any{"name": "Bea", "email": "bea@example.com"}, 200)
	a.freeOrder(e, "cleo@example.com", 1)

	got := a.expect("GET", "/me/export", ada, nil, 200)
	if account := got["account"].(map[string]any); account["email"] != "ada@example.com" {
		t.Fatalf("account = %v", account)
	}
	for part, n := range map[string]int{"sessions": 1, "organisations": 1, "invitations": 1, "orders": 1, "tickets": 2} {
		if rows := got[part].([]any); len(rows) != n {
			t.Errorf("%s: %d rows, want %d (%v)", part, len(rows), n, rows)
		}
	}
	if order := got["orders"].([]any)[0].(map[string]any); order["items"] != "2 × Guest list" || order["status"] != "confirmed" {
		t.Errorf("order = %v", order)
	}
	sentTo := 0
	for _, ticket := range got["tickets"].([]any) {
		if ticket.(map[string]any)["sent_to"] == "bea@example.com" {
			sentTo++
		}
	}
	if sentTo != 1 {
		t.Errorf("%d tickets sent on, want 1", sentTo)
	}
	if text := fmt.Sprint(got); strings.Contains(text, "cleo@") || strings.Contains(text, "argon") {
		t.Errorf("the export holds someone else's data or a secret: %s", text)
	}
}

func TestDeletingAnAccountKeepsTicketsUntilTheEventIsOver(t *testing.T) {
	a := newTestAPI(t)
	e := a.publishedEvent(map[string]any{"name": "Guest list", "price_minor": 0, "quantity": 10, "max_per_order": 4})
	ada := a.signUpVerified("ada@example.com", "ada's password")
	token, _ := a.freeOrder(e, "ada@example.com", 1)
	// A ticket Ada was sent, and an order that isn't hers.
	other, _ := a.freeOrder(e, "cleo@example.com", 1)
	a.expect("POST", "/public/orders/"+other+"/tickets/"+a.orderTickets(other)[0]["id"].(string)+"/transfer", "", map[string]any{"name": "Ada", "email": "ada@example.com"}, 200)

	if got := a.expect("POST", deletion, ada, map[string]any{"password": "not it"}, 422); got["fields"].(map[string]any)["password"] != "wrong" {
		t.Fatalf("a wrong password: %v", got)
	}
	a.expect("POST", deletion, ada, map[string]any{"password": "ada's password"}, 204)
	a.expect("GET", "/me", ada, nil, 401)
	a.expect("POST", "/auth/login", "", map[string]any{"email": "ada@example.com", "password": "ada's password"}, 401)

	// The event is to come: her ticket still works, and the door still knows her name.
	a.server.CleanUp(t.Context())
	if len(a.orderTickets(token)) != 1 || a.count("orders WHERE email = 'ada@example.com'") != 1 || a.count("tickets WHERE holder_email = 'ada@example.com'") != 1 {
		t.Fatal("details were erased before the event")
	}

	a.run(endEvents)
	a.server.CleanUp(t.Context())
	if n := a.count("orders WHERE email = 'ada@example.com' OR name = 'Ada'") + a.count("tickets WHERE holder_email = 'ada@example.com' OR holder_name = 'Ada'"); n != 0 {
		t.Fatalf("%d rows still name her after the event", n)
	}
	if a.count("orders") != 2 || a.count("tickets") != 2 || a.count("orders WHERE email = 'cleo@example.com'") != 1 {
		t.Fatal("more than her details went")
	}
	// Erased people aren't written to, and don't look like one buyer.
	a.expect("POST", e.base+"/events/"+e.id+"/messages", e.owner, map[string]any{"subject": "Thanks", "body": "See you"}, 409)
	a.expect("GET", e.base+"/events/"+e.id+"/orders", e.owner, nil, 200)
	a.expect("GET", e.base+"/events/"+e.id+"/attendees", e.owner, nil, 200)
}

func TestDeletingAnAccountLeavesNoOrganisationStranded(t *testing.T) {
	a := newTestAPI(t)
	e := a.publishedEvent(map[string]any{"name": "Guest list", "price_minor": 0, "quantity": 10, "max_per_order": 4})
	organisation := strings.TrimPrefix(e.base, "/organisations/")
	password := map[string]any{"password": "owner password"}
	refused := func(code string) {
		t.Helper()
		if got := a.expect("POST", deletion, e.owner, password, 409); got["code"] != code {
			t.Fatalf("code = %v, want %s", got["code"], code)
		}
	}

	door := a.signUpVerified("door@example.com", "door password")
	a.join(e.owner, organisation, "door@example.com", door, "door_staff")
	refused("last_owner")
	a.expect("POST", deletion, door, map[string]any{"password": "door password"}, 204)
	a.freeOrder(e, "ada@example.com", 1)
	refused("upcoming_events")

	// Once the event is over, its orders stay without members, and what was still to come is off sale.
	a.run(endEvents)
	a.run(`INSERT INTO events (organisation_id, venue_id, name, description, slug, starts_at, ends_at, time_zone, currency, published_at)
		SELECT organisation_id, venue_id, 'Next', '', 'next-1', now() + interval '1 day', now() + interval '2 days', time_zone, currency, now() FROM events`)
	a.createOrganisation(e.owner, "Never used")
	a.expect("POST", deletion, e.owner, password, 204)
	if a.count("organisations") != 1 || a.count("memberships") != 0 || a.count("orders") != 1 {
		t.Fatal("the unused organisation should go and the one with orders stay")
	}
	a.expect("GET", "/public/events/next-1", "", nil, 404)
}

func TestCleanUpDeletesOnlyWhatIsLongExpired(t *testing.T) {
	a := newTestAPI(t)
	a.server.Payments = &fakePayments{}
	e := a.publishedEvent(map[string]any{"name": "Standing", "price_minor": 2500, "quantity": 10, "max_per_order": 4})
	buy := func(email string) (token, id string) {
		made := a.expect("POST", "/public/events/"+e.slug+"/orders", "", order(email, e.types["Standing"], 1), 201)
		return made["token"].(string), made["order"].(map[string]any)["id"].(string)
	}
	_, left := buy("left@example.com")
	started, paidLate := buy("late@example.com")
	a.expect("POST", "/public/orders/"+started+"/payment", "", nil, 200)
	_, recent := buy("recent@example.com")
	a.run("UPDATE orders SET expires_at = now() - interval '31 days' WHERE id <> $1", recent)
	a.run("UPDATE orders SET expires_at = now() - interval '1 day' WHERE id = $1", recent)
	a.signUpVerified("old@example.com", "old password")
	a.run("UPDATE sessions SET expires_at = now() - interval '1 minute' FROM users WHERE users.id = user_id AND users.email = 'old@example.com'")

	a.server.CleanUp(t.Context())
	if a.count("orders WHERE id = $1", left) != 0 || a.count("orders WHERE id = $1 AND email <> ''", recent) != 1 {
		t.Fatal("the abandoned order should go and the recent one stay")
	}
	if a.count("sessions") != 1 {
		t.Fatal("the expired session should go and the owner's stay")
	}

	// A payment that arrives after all finds its order, and goes back.
	if a.count("orders WHERE id = $1 AND email = '' AND name = ''", paidLate) != 1 {
		t.Fatal("the order with a payment started should stay, without its buyer")
	}
	a.webhook("signed", "evt_late", "payment_intent.succeeded", "pi_"+paidLate)
	if a.count("orders WHERE id = $1 AND status = 'refunded'", paidLate) != 1 {
		t.Fatal("the late payment wasn't refunded")
	}
}
