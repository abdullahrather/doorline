package httpapi

import (
	"bytes"
	"crypto/ed25519"
	"encoding/base64"
	"regexp"
	"strings"
	"testing"
	"time"

	"github.com/abdullahrather/doorline/server/internal/tickets"
	"github.com/google/uuid"
)

// ticketKey fetches the event's public key the way a scanner would.
func (a *testAPI) ticketKey(e saleEvent, token string) ed25519.PublicKey {
	a.t.Helper()
	got := a.expect("GET", e.base+"/events/"+e.id+"/ticket-key", token, nil, 200)
	key, err := base64.RawURLEncoding.DecodeString(got["public_key"].(string))
	if got["algorithm"] != "Ed25519" || err != nil || len(key) != ed25519.PublicKeySize {
		a.t.Fatalf("key = %v (%v)", got, err)
	}
	return key
}

// orderTickets reads an order's tickets as its buyer sees them.
func (a *testAPI) orderTickets(token string) []map[string]any {
	a.t.Helper()
	out := []map[string]any{}
	for _, t := range a.expect("GET", "/public/orders/"+token, "", nil, 200)["tickets"].([]any) {
		out = append(out, t.(map[string]any))
	}
	return out
}

func TestConfirmedOrdersGetSignedTickets(t *testing.T) {
	a := newTestAPI(t)
	a.server.Payments = &fakePayments{}
	e := a.publishedEvent(
		map[string]any{"name": "Standing", "price_minor": 2500, "quantity": 10, "max_per_order": 4},
		map[string]any{"name": "Guest list", "price_minor": 0, "quantity": 10, "max_per_order": 4},
	)

	// A free order is confirmed at once and gets one ticket per admission.
	free := a.expect("POST", "/public/events/"+e.slug+"/orders", "", order("ada@example.com", e.types["Guest list"], 2), 201)
	if n := len(free["order"].(map[string]any)["tickets"].([]any)); n != 2 {
		t.Fatalf("free order has %d tickets", n)
	}

	// Door staff fetch the key; it checks every code, and each code names its own ticket.
	door := a.signUpVerified("door@example.com", "door password")
	a.join(e.owner, strings.TrimPrefix(e.base, "/organisations/"), "door@example.com", door, "door_staff")
	key := a.ticketKey(e, door)
	seen := map[uuid.UUID]bool{}
	for _, ticket := range a.orderTickets(free["token"].(string)) {
		got, err := tickets.Verify(key, ticket["code"].(string))
		if err != nil {
			t.Fatalf("code doesn't verify: %v", err)
		}
		if got.ID.String() != ticket["id"] || got.EventID.String() != e.id || got.TicketTypeID.String() != e.types["Guest list"] || got.Version != 1 || ticket["name"] != "Guest list" {
			t.Fatalf("code says %+v for ticket %v", got, ticket)
		}
		seen[got.ID] = true
	}
	if len(seen) != 2 {
		t.Fatalf("tickets aren't distinct: %v", seen)
	}

	// A paid order has no tickets until the payment arrives.
	paid := a.expect("POST", "/public/events/"+e.slug+"/orders", "", order("bea@example.com", e.types["Standing"], 3), 201)
	token, orderID := paid["token"].(string), paid["order"].(map[string]any)["id"].(string)
	if n := len(a.orderTickets(token)); n != 0 {
		t.Fatalf("pending order has %d tickets", n)
	}
	a.expect("POST", "/public/orders/"+token+"/payment", "", nil, 200)
	a.webhook("signed", "evt_"+orderID, "payment_intent.succeeded", "pi_"+orderID)
	// Stripe sending the event again issues nothing more.
	a.webhook("signed", "evt_"+orderID, "payment_intent.succeeded", "pi_"+orderID)
	if n := len(a.orderTickets(token)); n != 3 {
		t.Fatalf("paid order has %d tickets", n)
	}

	// Another event's key doesn't check these codes.
	other := saleEvent{base: "/organisations/" + a.createOrganisation(e.owner, "Other Org"), owner: e.owner}
	venue := a.expect("POST", other.base+"/venues", e.owner, map[string]any{"name": "Hall", "address": "Weg 2", "city": "Bremen", "country": "DE"}, 201)["id"].(string)
	other.id = a.expect("POST", other.base+"/events", e.owner, map[string]any{
		"venue_id": venue, "name": "Other", "starts_at": time.Now().Add(48 * time.Hour), "ends_at": time.Now().Add(50 * time.Hour), "time_zone": "Europe/Berlin", "currency": "EUR",
	}, 201)["id"].(string)
	if _, err := tickets.Verify(a.ticketKey(other, e.owner), a.orderTickets(token)[0]["code"].(string)); err != tickets.ErrInvalid {
		t.Fatalf("other event's key: err = %v", err)
	}

	// Only members get the key.
	stranger := a.signUpVerified("stranger@example.com", "stranger password")
	a.expect("GET", e.base+"/events/"+e.id+"/ticket-key", stranger, nil, 404)
	a.expect("GET", e.base+"/events/"+e.id+"/ticket-key", "", nil, 401)
}

func TestAFullRefundCancelsTheTickets(t *testing.T) {
	a := newTestAPI(t)
	a.server.Payments = &fakePayments{}
	e := a.publishedEvent(map[string]any{"name": "Standing", "price_minor": 2500, "quantity": 10, "max_per_order": 4})
	created := a.expect("POST", "/public/events/"+e.slug+"/orders", "", order("ada@example.com", e.types["Standing"], 2), 201)
	token, orderID := created["token"].(string), created["order"].(map[string]any)["id"].(string)
	a.expect("POST", "/public/orders/"+token+"/payment", "", nil, 200)
	a.webhook("signed", "evt_"+orderID, "payment_intent.succeeded", "pi_"+orderID)
	refunds := e.base + "/events/" + e.id + "/orders/" + orderID + "/refunds"

	// Part of the money back keeps the tickets.
	a.expect("POST", refunds, e.owner, map[string]any{"amount_minor": 1000}, 200)
	if n := len(a.orderTickets(token)); n != 2 {
		t.Fatalf("after a part refund: %d tickets", n)
	}
	// The rest cancels them.
	a.expect("POST", refunds, e.owner, map[string]any{"amount_minor": 4000}, 200)
	if n := len(a.orderTickets(token)); n != 0 {
		t.Fatalf("after a full refund: %d tickets", n)
	}
}

func TestTheReceiptCarriesTheTicketsAsAPDF(t *testing.T) {
	a := newTestAPI(t)
	a.server.Payments = &fakePayments{}
	e := a.publishedEvent(
		map[string]any{"name": "Standing", "price_minor": 2500, "quantity": 10, "max_per_order": 4},
		map[string]any{"name": "Guest list", "price_minor": 0, "quantity": 10, "max_per_order": 4},
	)
	pages := regexp.MustCompile(`/Type /Page\b[^s]`)

	// A free order's receipt, in German as the buyer asked.
	a.expect("POST", "/public/events/"+e.slug+"/orders", "", order("ada@example.com", e.types["Guest list"], 2), 201)
	receipt := a.mail.to("ada@example.com")[0]
	if len(receipt.Attachments) != 1 {
		t.Fatalf("attachments = %d", len(receipt.Attachments))
	}
	pdf := receipt.Attachments[0]
	if !strings.HasPrefix(pdf.Name, "doorline-tickets-") || pdf.ContentType != "application/pdf" || !bytes.HasPrefix(pdf.Data, []byte("%PDF-")) {
		t.Fatalf("attachment %q %q", pdf.Name, pdf.ContentType)
	}
	if n := len(pages.FindAll(pdf.Data, -1)); n != 2 {
		t.Fatalf("%d pages, want 2", n)
	}
	if !strings.Contains(receipt.Body, "Ihre Tickets hängen als PDF an") {
		t.Fatalf("body = %s", receipt.Body)
	}

	// A paid order's receipt comes with the webhook.
	paid := a.expect("POST", "/public/events/"+e.slug+"/orders", "", order("bea@example.com", e.types["Standing"], 3), 201)
	token, orderID := paid["token"].(string), paid["order"].(map[string]any)["id"].(string)
	a.expect("POST", "/public/orders/"+token+"/payment", "", nil, 200)
	a.webhook("signed", "evt_"+orderID, "payment_intent.succeeded", "pi_"+orderID)
	sent := a.mail.to("bea@example.com")
	if len(sent) != 1 || len(sent[0].Attachments) != 1 || len(pages.FindAll(sent[0].Attachments[0].Data, -1)) != 3 {
		t.Fatalf("paid receipt: %d mails", len(sent))
	}
}

func TestTicketKeysAreSealedInTheDatabase(t *testing.T) {
	a := newTestAPI(t)
	ctx := t.Context()
	sealing := a.server.TicketKeys
	stored := func(e saleEvent) (seed []byte) {
		t.Helper()
		if err := a.pool.QueryRow(ctx, "SELECT ticket_key_seed FROM events WHERE id = $1", e.id).Scan(&seed); err != nil {
			t.Fatal(err)
		}
		return seed
	}

	// An event made before there was a secret has its seed as it is, and a buyer has a code.
	a.server.TicketKeys = tickets.Keys{}
	e := a.publishedEvent(map[string]any{"name": "Guest list", "price_minor": 0, "quantity": 10, "max_per_order": 4})
	if n := len(stored(e)); n != 32 {
		t.Fatalf("without a secret the seed is %d bytes", n)
	}
	buyer := a.expect("POST", "/public/events/"+e.slug+"/orders", "", order("ada@example.com", e.types["Guest list"], 1), 201)["token"].(string)
	key, code := a.ticketKey(e, e.owner), a.orderTickets(buyer)[0]["code"]

	// The next start with a secret seals it. Scanners' keys and codes already sent stay the same.
	a.server.TicketKeys = sealing
	for range 2 { // sealing again changes nothing
		if err := a.server.SealTicketKeys(ctx); err != nil {
			t.Fatal(err)
		}
	}
	if n := len(stored(e)); n != 60 {
		t.Fatalf("the seed wasn't sealed: %d bytes", n)
	}
	if !bytes.Equal(a.ticketKey(e, e.owner), key) || a.orderTickets(buyer)[0]["code"] != code {
		t.Fatal("sealing changed the event's key or a ticket's code")
	}

	// A new event's seed is sealed from the start.
	venue := a.expect("POST", e.base+"/venues", e.owner, map[string]any{"name": "Hall", "address": "Weg 2", "city": "Bremen", "country": "DE"}, 201)["id"]
	made := a.expect("POST", e.base+"/events", e.owner, map[string]any{
		"venue_id": venue, "name": "Other", "starts_at": time.Now().Add(48 * time.Hour), "ends_at": time.Now().Add(50 * time.Hour), "time_zone": "Europe/Berlin", "currency": "EUR",
	}, 201)
	if n := len(stored(saleEvent{id: made["id"].(string)})); n != 60 {
		t.Fatalf("a new event's seed is %d bytes", n)
	}

	// Without the secret, or with another, the server refuses to start instead of failing at the door.
	wrong, _ := tickets.NewKeys(bytes.Repeat([]byte{2}, tickets.SecretSize))
	for name, keys := range map[string]tickets.Keys{"no secret": {}, "another secret": wrong} {
		a.server.TicketKeys = keys
		if err := a.server.SealTicketKeys(ctx); err == nil {
			t.Errorf("%s: started", name)
		}
	}
}
