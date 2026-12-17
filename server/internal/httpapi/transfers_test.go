package httpapi

import (
	"context"
	"net/http"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/abdullahrather/doorline/server/internal/tickets"
)

func to(email, name, locale string) map[string]any {
	return map[string]any{"email": email, "name": name, "locale": locale}
}

// freeOrder orders quantity free tickets and returns the buyer's token and the order.
func (a *testAPI) freeOrder(e saleEvent, email string, quantity int) (string, map[string]any) {
	a.t.Helper()
	created := a.expect("POST", "/public/events/"+e.slug+"/orders", "", order(email, e.types["Guest list"], quantity), 201)
	return created["token"].(string), created["order"].(map[string]any)
}

func guestList() map[string]any {
	return map[string]any{"name": "Guest list", "price_minor": 0, "quantity": 10, "max_per_order": 4}
}

func TestTicketsAreSentOn(t *testing.T) {
	a := newTestAPI(t)
	e := a.publishedEvent(guestList())
	key := a.ticketKey(e, e.owner)
	buyer, _ := a.freeOrder(e, "ada@example.com", 2)
	before := a.orderTickets(buyer)
	id := before[0]["id"].(string)
	path := "/public/orders/" + buyer + "/tickets/" + id + "/transfer"

	// The buyer sends one; the order keeps the other and names who got the first, without its code.
	got := a.expect("POST", path, "", to(" Bea@Example.com ", "Bea", "en"), 200)
	mine, sent := got["tickets"].([]any), got["sent_tickets"].([]any)
	if len(mine) != 1 || mine[0].(map[string]any)["id"] != before[1]["id"] {
		t.Fatalf("tickets = %v", mine)
	}
	if len(sent) != 1 {
		t.Fatalf("sent = %v", sent)
	}
	if s := sent[0].(map[string]any); s["id"] != id || s["sent_to"] != "bea@example.com" || s["name"] != "Guest list" || s["code"] != nil {
		t.Fatalf("sent = %v", s)
	}

	// Bea gets a link of her own and a PDF, in her language.
	received := a.mail.to("bea@example.com")
	if len(received) != 1 || received[0].Subject != "Ada Buyer sent you a ticket for Summer Jazz" || len(received[0].Attachments) != 1 ||
		!strings.Contains(received[0].Body, "http://web.test/en/tickets/") {
		t.Fatalf("mail = %+v", received)
	}
	bea := ticketToken(t, received[0].Body)
	held := a.expect("GET", "/public/tickets/"+bea, "", nil, 200)
	if held["id"] != id || held["status"] != "valid" || held["holder_name"] != "Bea" || held["event"].(map[string]any)["slug"] != e.slug {
		t.Fatalf("held = %v", held)
	}

	// The same ticket with a newer version, so the buyer's old code is out of date.
	old, err := tickets.Verify(key, before[0]["code"].(string))
	if err != nil {
		t.Fatal(err)
	}
	now, err := tickets.Verify(key, held["code"].(string))
	if err != nil || now.ID != old.ID || old.Version != 1 || now.Version != 2 {
		t.Fatalf("old %+v, now %+v (%v)", old, now, err)
	}

	// It's Bea's now: the buyer can't send it again, but she can, and then her link is dead.
	if body := a.expect("POST", path, "", to("cleo@example.com", "Cleo", "de"), 409); errorCode(body) != "not_transferable" {
		t.Fatalf("body = %v", body)
	}
	a.expect("POST", "/public/tickets/"+bea+"/transfer", "", to("cleo@example.com", "Cleo", "de"), 204)
	a.expect("GET", "/public/tickets/"+bea, "", nil, 404)
	a.expect("POST", "/public/tickets/"+bea+"/transfer", "", to("dan@example.com", "Dan", "de"), 404)
	received = a.mail.to("cleo@example.com")
	if len(received) != 1 || received[0].Subject != "Bea hat Ihnen ein Ticket für Summer Jazz geschickt" || !strings.Contains(received[0].Body, "http://web.test/de/tickets/") {
		t.Fatalf("mail = %+v", received)
	}
	held = a.expect("GET", "/public/tickets/"+ticketToken(t, received[0].Body), "", nil, 200)
	if now, err := tickets.Verify(key, held["code"].(string)); err != nil || now.Version != 3 {
		t.Fatalf("now %+v (%v)", now, err)
	}
}

// ticketToken takes the token out of a transfer email's link.
func ticketToken(t *testing.T, body string) string {
	t.Helper()
	_, rest, found := strings.Cut(body, "/tickets/")
	token, _, ended := strings.Cut(rest, "\n")
	if !found || !ended {
		t.Fatalf("no ticket link in %q", body)
	}
	return token
}

func TestTransfersAreChecked(t *testing.T) {
	a := newTestAPI(t)
	e := a.publishedEvent(guestList())
	buyer, _ := a.freeOrder(e, "ada@example.com", 1)
	other, _ := a.freeOrder(e, "eve@example.com", 1)
	id := a.orderTickets(buyer)[0]["id"].(string)
	path := "/public/orders/" + buyer + "/tickets/" + id + "/transfer"

	for name, body := range map[string]map[string]any{
		"email":  to("not an address", "Bea", "en"),
		"name":   to("bea@example.com", "  ", "en"),
		"locale": to("bea@example.com", "Bea", "fr"),
	} {
		if got := a.expect("POST", path, "", body, 422); field(got, name) == nil {
			t.Fatalf("%s: %v", name, got)
		}
	}

	// Someone else's order can't send this ticket, and unknown links find nothing.
	a.expect("POST", "/public/orders/"+other+"/tickets/"+id+"/transfer", "", to("eve@example.com", "Eve", "en"), 404)
	a.expect("POST", "/public/orders/nope/tickets/"+id+"/transfer", "", to("eve@example.com", "Eve", "en"), 404)
	a.expect("GET", "/public/tickets/nope", "", nil, 404)

	// Once the event is over, tickets stay where they are.
	if _, err := a.pool.Exec(context.Background(), "UPDATE events SET starts_at = now() - interval '3 hours', ends_at = now() - interval '1 hour' WHERE id = $1", e.id); err != nil {
		t.Fatal(err)
	}
	a.expect("POST", path, "", to("bea@example.com", "Bea", "en"), 409)

	// Each transfer sends an email, so they are limited.
	status := 0
	for range 12 {
		if status, _ = a.call("POST", path, "", to("bea@example.com", "Bea", "en")); status == http.StatusTooManyRequests {
			break
		}
	}
	if status != http.StatusTooManyRequests {
		t.Fatalf("status = %d, want 429", status)
	}
	if sent := a.mail.to("bea@example.com"); len(sent) != 0 {
		t.Fatalf("%d mails for refused transfers", len(sent))
	}
}

func TestATicketIsSentOnce(t *testing.T) {
	a := newTestAPI(t)
	e := a.publishedEvent(guestList())
	buyer, _ := a.freeOrder(e, "ada@example.com", 1)
	path := "/public/orders/" + buyer + "/tickets/" + a.orderTickets(buyer)[0]["id"].(string) + "/transfer"

	// Hold the ticket, so every request is under way before any can finish.
	ctx := t.Context()
	tx, err := a.pool.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := tx.Exec(ctx, "SELECT 1 FROM tickets FOR UPDATE"); err != nil {
		t.Fatal(err)
	}
	statuses := make([]int, 3)
	var wg sync.WaitGroup
	for i := range statuses {
		wg.Go(func() { statuses[i], _ = a.call("POST", path, "", to("bea@example.com", "Bea", "en")) })
	}
	time.Sleep(300 * time.Millisecond)
	if err := tx.Commit(ctx); err != nil {
		t.Fatal(err)
	}
	wg.Wait()
	sent := 0
	for _, s := range statuses {
		switch s {
		case 200:
			sent++
		case 409:
		default:
			t.Fatalf("statuses = %v", statuses)
		}
	}
	if sent != 1 {
		t.Fatalf("sent %d times: %v", sent, statuses)
	}
}

func TestARefundCancelsSentTicketsToo(t *testing.T) {
	a := newTestAPI(t)
	a.server.Payments = &fakePayments{}
	e := a.publishedEvent(map[string]any{"name": "Standing", "price_minor": 2500, "quantity": 10, "max_per_order": 4})
	created := a.expect("POST", "/public/events/"+e.slug+"/orders", "", order("ada@example.com", e.types["Standing"], 1), 201)
	buyer, orderID := created["token"].(string), created["order"].(map[string]any)["id"].(string)
	a.expect("POST", "/public/orders/"+buyer+"/payment", "", nil, 200)
	a.webhook("signed", "evt_"+orderID, "payment_intent.succeeded", "pi_"+orderID)
	id := a.orderTickets(buyer)[0]["id"].(string)
	a.expect("POST", "/public/orders/"+buyer+"/tickets/"+id+"/transfer", "", to("bea@example.com", "Bea", "en"), 200)
	bea := ticketToken(t, a.mail.to("bea@example.com")[0].Body)

	a.expect("POST", e.base+"/events/"+e.id+"/orders/"+orderID+"/refunds", e.owner, map[string]any{"amount_minor": 2500}, 200)
	held := a.expect("GET", "/public/tickets/"+bea, "", nil, 200)
	if held["status"] != "cancelled" || held["code"] != nil {
		t.Fatalf("held = %v", held)
	}
	a.expect("POST", "/public/tickets/"+bea+"/transfer", "", to("cleo@example.com", "Cleo", "en"), 409)
}

func TestAccountsSeeTheirTicketsByEmail(t *testing.T) {
	a := newTestAPI(t)
	e := a.publishedEvent(guestList())
	ada := a.signUpVerified("ada@example.com", "ada password")
	bea := a.signUpVerified("bea@example.com", "bea password")
	key := a.ticketKey(e, e.owner)
	mine := func(token string) []map[string]any { return a.list("/me/tickets", token) }

	// Bought with the address in another case, before or after signing up, it's the same person.
	buyer, _ := a.freeOrder(e, "Ada@Example.com", 2)
	got := mine(ada)
	if len(got) != 2 || got[0]["holder_name"] != "Ada Buyer" || got[0]["event"].(map[string]any)["venue"].(map[string]any)["city"] != "Hamburg" {
		t.Fatalf("ada = %v", got)
	}
	if _, err := tickets.Verify(key, got[0]["code"].(string)); err != nil {
		t.Fatal(err)
	}

	// Sent on, a ticket moves to the account of the address it went to, with its new code.
	id := got[0]["id"].(string)
	a.expect("POST", "/public/orders/"+buyer+"/tickets/"+id+"/transfer", "", to("bea@example.com", "Bea", "en"), 200)
	if got := mine(ada); len(got) != 1 || got[0]["id"] == id {
		t.Fatalf("ada = %v", got)
	}
	got = mine(bea)
	if len(got) != 1 || got[0]["id"] != id || got[0]["holder_name"] != "Bea" {
		t.Fatalf("bea = %v", got)
	}
	if now, err := tickets.Verify(key, got[0]["code"].(string)); err != nil || now.Version != 2 {
		t.Fatalf("bea's code: %+v (%v)", now, err)
	}

	// Nobody else sees them, and nothing shows once the event is over.
	if got := mine(a.signUpVerified("eve@example.com", "eve password")); len(got) != 0 {
		t.Fatalf("eve = %v", got)
	}
	a.expect("GET", "/me/tickets", "", nil, 401)
	if _, err := a.pool.Exec(context.Background(), "UPDATE events SET starts_at = now() - interval '3 hours', ends_at = now() - interval '1 hour' WHERE id = $1", e.id); err != nil {
		t.Fatal(err)
	}
	if got := mine(ada); len(got) != 0 {
		t.Fatalf("after the event: %v", got)
	}
}
