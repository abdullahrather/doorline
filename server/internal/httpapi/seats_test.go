package httpapi

import (
	"encoding/json"
	"fmt"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/abdullahrather/doorline/server/internal/tickets"
)

// seatRows draws rows of seats, such as seatRows(3, "A") for A1 to A3.
func seatRows(perRow int, rows ...string) []map[string]any {
	out := []map[string]any{}
	for y, row := range rows {
		for n := 1; n <= perRow; n++ {
			out = append(out, map[string]any{"row": row, "number": fmt.Sprint(n), "x": float64(n * 10), "y": float64(y * 10)})
		}
	}
	return out
}

// seatedVenue is a venue with sections, and their seats' IDs by section, row and number, such as "Stalls A1".
type seatedVenue struct {
	base, owner, id string
	sections        map[string]string
	seats           map[string]string
}

func (a *testAPI) seatedVenue(sections map[string][]map[string]any) seatedVenue {
	a.t.Helper()
	owner := a.signUpVerified("owner@example.com", "owner password")
	base := "/organisations/" + a.createOrganisation(owner, "Night Owl Concerts")
	v := seatedVenue{base: base, owner: owner, sections: map[string]string{}, seats: map[string]string{}}
	v.id = a.expect("POST", base+"/venues", owner, map[string]any{"name": "Lantern Room", "address": "Kai 1", "city": "Hamburg", "country": "DE"}, 201)["id"].(string)
	for name, seats := range sections {
		v.add(a, a.expect("POST", base+"/venues/"+v.id+"/sections", owner, map[string]any{"name": name, "seats": seats}, 201))
	}
	return v
}

func (v seatedVenue) add(a *testAPI, section map[string]any) {
	v.sections[section["name"].(string)] = section["id"].(string)
	for _, s := range section["seats"].([]any) {
		s := s.(map[string]any)
		v.seats[section["name"].(string)+" "+s["row"].(string)+s["number"].(string)] = s["id"].(string)
	}
}

// seatedEvent publishes an event at the venue with these ticket types; "sections" lists section names.
func (a *testAPI) seatedEvent(v seatedVenue, ticketTypes ...map[string]any) saleEvent {
	a.t.Helper()
	starts := time.Now().Add(30 * 24 * time.Hour).UTC().Truncate(time.Second)
	created := a.expect("POST", v.base+"/events", v.owner, map[string]any{
		"venue_id": v.id, "name": "Paper Moons", "starts_at": starts, "ends_at": starts.Add(3 * time.Hour), "time_zone": "Europe/Berlin", "currency": "EUR",
	}, 201)
	e := saleEvent{base: v.base, id: created["id"].(string), slug: created["slug"].(string), owner: v.owner, types: map[string]string{}}
	for _, t := range ticketTypes {
		if names, ok := t["sections"].([]string); ok {
			ids := []string{}
			for _, n := range names {
				ids = append(ids, v.sections[n])
			}
			delete(t, "sections")
			t["section_ids"] = ids
		}
		e.types[t["name"].(string)] = a.expect("POST", v.base+"/events/"+e.id+"/ticket-types", v.owner, t, 201)["id"].(string)
	}
	a.expect("POST", v.base+"/events/"+e.id+"/publish", v.owner, nil, 200)
	return e
}

// seatOrder orders one ticket of ticketType per seat.
func seatOrder(email, ticketType string, seats ...string) map[string]any {
	return map[string]any{"email": email, "name": "Ada Buyer", "locale": "en", "items": []map[string]any{
		{"ticket_type_id": ticketType, "quantity": len(seats), "seat_ids": seats},
	}}
}

// seatStatus is each seat's status on the public seat map, by ID.
func (a *testAPI) seatStatus(slug string) map[string]any {
	a.t.Helper()
	out := map[string]any{}
	for _, section := range a.expect("GET", "/public/events/"+slug+"/seats", "", nil, 200)["sections"].([]any) {
		for _, s := range section.(map[string]any)["seats"].([]any) {
			out[s.(map[string]any)["id"].(string)] = s.(map[string]any)["status"]
		}
	}
	return out
}

func TestSeatMapsAreDrawnAndRedrawn(t *testing.T) {
	a := newTestAPI(t)
	v := a.seatedVenue(map[string][]map[string]any{"Stalls": seatRows(3, "A", "B")})
	path := v.base + "/venues/" + v.id + "/sections"

	for name, body := range map[string]map[string]any{
		"name taken":     {"name": "Stalls", "seats": seatRows(1, "A")},
		"no seats":       {"name": "Circle", "seats": []any{}},
		"same seat":      {"name": "Circle", "seats": append(seatRows(1, "A"), seatRows(1, "A")...)},
		"off the map":    {"name": "Circle", "seats": []any{map[string]any{"row": "A", "number": "1", "x": -1, "y": 0}}},
		"unknown kind":   {"name": "Circle", "seats": []any{map[string]any{"row": "A", "number": "1", "x": 0, "y": 0, "kind": "sofa"}}},
		"long row label": {"name": "Circle", "seats": []any{map[string]any{"row": strings.Repeat("A", 11), "number": "1", "x": 0, "y": 0}}},
	} {
		got := a.expect("POST", path, v.owner, body, 422)
		want := map[string]string{"name taken": "taken", "no seats": "required"}[name]
		if want == "" {
			want = "invalid"
		}
		key := "seats"
		if name == "name taken" {
			key = "name"
		}
		if field(got, key) != want {
			t.Errorf("%s: %v", name, got)
		}
	}

	// Redrawn: A1 moves and becomes a wheelchair space, row B goes, row C comes. A1 keeps its ID.
	seats := seatRows(3, "A", "C")
	seats[0]["x"], seats[0]["kind"] = 5.5, "wheelchair"
	got := a.expect("PUT", path+"/"+v.sections["Stalls"], v.owner, map[string]any{"name": "Parkett", "seats": seats}, 200)
	first := got["seats"].([]any)[0].(map[string]any)
	if got["name"] != "Parkett" || len(got["seats"].([]any)) != 6 || first["id"] != v.seats["Stalls A1"] || first["x"] != 5.5 || first["kind"] != "wheelchair" {
		t.Fatalf("redrawn = %v", got)
	}
	if listed := a.list(path, v.owner); len(listed) != 1 || len(listed[0]["seats"].([]any)) != 6 {
		t.Fatalf("listed = %v", listed)
	}

	// Door staff see the map but can't change it; other organisations don't see it at all.
	staff := a.signUpVerified("door@example.com", "door password")
	a.join(v.owner, strings.TrimPrefix(v.base, "/organisations/"), "door@example.com", staff, "door_staff")
	a.list(path, staff)
	a.expect("POST", path, staff, map[string]any{"name": "Circle", "seats": seatRows(1, "A")}, 403)
	a.expect("DELETE", path+"/"+v.sections["Stalls"], staff, nil, 403)
	outsider := a.signUpVerified("other@example.com", "other password")
	a.expect("GET", path, outsider, nil, 404)

	a.expect("DELETE", path+"/"+v.sections["Stalls"], v.owner, nil, 204)
	a.expect("DELETE", path+"/"+v.sections["Stalls"], v.owner, nil, 404)
}

func TestSeatedOrdersHoldTheirSeats(t *testing.T) {
	a := newTestAPI(t)
	v := a.seatedVenue(map[string][]map[string]any{"Stalls": seatRows(4, "A", "B"), "Circle": seatRows(2, "A")})
	e := a.seatedEvent(v,
		map[string]any{"name": "Stalls", "price_minor": 0, "quantity": 8, "max_per_order": 4, "sections": []string{"Stalls"}},
		map[string]any{"name": "Standing", "price_minor": 0, "quantity": 50, "max_per_order": 4},
	)
	path := "/public/events/" + e.slug + "/orders"
	stalls, a1, a2, b1 := e.types["Stalls"], v.seats["Stalls A1"], v.seats["Stalls A2"], v.seats["Stalls B1"]

	types := a.expect("GET", "/public/events/"+e.slug, "", nil, 200)["ticket_types"].([]any)
	for _, tt := range types {
		tt := tt.(map[string]any)
		if tt["seated"] != (tt["name"] == "Stalls") {
			t.Errorf("%s seated = %v", tt["name"], tt["seated"])
		}
	}
	seatMap := a.expect("GET", "/public/events/"+e.slug+"/seats", "", nil, 200)["sections"].([]any)
	if len(seatMap) != 1 || seatMap[0].(map[string]any)["name"] != "Stalls" || len(seatMap[0].(map[string]any)["seats"].([]any)) != 8 {
		t.Fatalf("seat map = %v (only sections a ticket type sells)", seatMap)
	}

	for name, c := range map[string]struct {
		body       map[string]any
		key, value string
	}{
		"no seats":          {order("ada@example.com", stalls, 1), stalls, "seats"},
		"fewer seats":       {map[string]any{"email": "ada@example.com", "name": "Ada", "items": []map[string]any{{"ticket_type_id": stalls, "quantity": 2, "seat_ids": []string{a1}}}}, stalls, "seats"},
		"seats on standing": {seatOrder("ada@example.com", e.types["Standing"], a1), e.types["Standing"], "seats"},
		"other section":     {seatOrder("ada@example.com", stalls, v.seats["Circle A1"]), v.seats["Circle A1"], "not_found"},
		"same seat twice":   {seatOrder("ada@example.com", stalls, a1, a1), a1, "twice"},
	} {
		if got := a.expect("POST", path, "", c.body, 422); field(got, c.key) != c.value {
			t.Errorf("%s: %v", name, got)
		}
	}

	// A free order is confirmed at once: each ticket has its seat, and its code says which.
	created := a.expect("POST", path, "", seatOrder("ada@example.com", stalls, a1, a2), 201)
	seats := created["order"].(map[string]any)["seats"].([]any)
	if len(seats) != 2 || seats[0].(map[string]any)["seat"].(map[string]any)["section"] != "Stalls" {
		t.Fatalf("order seats = %v", seats)
	}
	key := a.ticketKey(e, e.owner)
	got := map[string]bool{}
	for _, ticket := range a.orderTickets(created["token"].(string)) {
		seat := ticket["seat"].(map[string]any)
		read, err := tickets.Verify(key, ticket["code"].(string))
		if err != nil || read.Seat != (tickets.Seat{Section: "Stalls", Row: seat["row"].(string), Number: seat["number"].(string)}) {
			t.Fatalf("code %v reads %+v, %v", ticket, read, err)
		}
		got[seat["row"].(string)+seat["number"].(string)] = true
	}
	if !got["A1"] || !got["A2"] || len(got) != 2 {
		t.Fatalf("tickets for %v", got)
	}
	if status := a.seatStatus(e.slug); status[a1] != "sold" || status[a2] != "sold" || status[b1] != "available" {
		t.Fatalf("status = %v", status)
	}
	_, door := a.doorList(e, e.owner)
	for _, ticket := range door {
		if ticket["seat"] == nil {
			t.Fatalf("door ticket without a seat: %v", ticket)
		}
	}

	// Taken seats can't be had again; a standing ticket still has no seat and a format 1 code.
	if got := a.expect("POST", path, "", seatOrder("bea@example.com", stalls, a2, b1), 422); field(got, a2) != "taken" || field(got, b1) != nil {
		t.Fatalf("got = %v", got)
	}
	standing := a.expect("POST", path, "", order("bea@example.com", e.types["Standing"], 1), 201)
	if ticket := a.orderTickets(standing["token"].(string))[0]; ticket["seat"] != nil || len(ticket["code"].(string)) != 156 {
		t.Fatalf("standing ticket = %v", ticket)
	}

	// The buyer's account lists the seat too.
	buyer := a.signUpVerified("ada@example.com", "ada password")
	if mine := a.list("/me/tickets", buyer); len(mine) != 2 || mine[0]["seat"] == nil {
		t.Fatalf("my tickets = %v", mine)
	}
}

func TestHeldSeatsFreeUpWhenTheHoldEnds(t *testing.T) {
	a := newTestAPI(t)
	a.server.Payments = &fakePayments{}
	v := a.seatedVenue(map[string][]map[string]any{"Stalls": seatRows(2, "A")})
	e := a.seatedEvent(v, map[string]any{"name": "Stalls", "price_minor": 3000, "quantity": 2, "max_per_order": 2, "sections": []string{"Stalls"}})
	path, a1 := "/public/events/"+e.slug+"/orders", v.seats["Stalls A1"]

	held := a.expect("POST", path, "", seatOrder("ada@example.com", e.types["Stalls"], a1), 201)["order"].(map[string]any)
	if a.seatStatus(e.slug)[a1] != "held" {
		t.Fatal("not held")
	}
	if got := a.expect("POST", path, "", seatOrder("bea@example.com", e.types["Stalls"], a1), 422); field(got, a1) != "taken" {
		t.Fatalf("got = %v", got)
	}
	a.expire(held["id"])
	if a.seatStatus(e.slug)[a1] != "available" {
		t.Fatal("still held after the hold ran out")
	}
	a.expect("POST", path, "", seatOrder("bea@example.com", e.types["Stalls"], a1), 201)
	if a.seatStatus(e.slug)[a1] != "held" {
		t.Fatal("not held for the second buyer")
	}
}

func TestLatePaymentsForTakenSeatsAreRefunded(t *testing.T) {
	a := newTestAPI(t)
	stripe := &fakePayments{}
	a.server.Payments = stripe
	v := a.seatedVenue(map[string][]map[string]any{"Stalls": seatRows(2, "A")})
	e := a.seatedEvent(v, map[string]any{"name": "Stalls", "price_minor": 3000, "quantity": 2, "max_per_order": 2, "sections": []string{"Stalls"}})
	pay := func(email string, seat string) (token, orderID string) {
		created := a.expect("POST", "/public/events/"+e.slug+"/orders", "", seatOrder(email, e.types["Stalls"], seat), 201)
		token, orderID = created["token"].(string), created["order"].(map[string]any)["id"].(string)
		a.expect("POST", "/public/orders/"+token+"/payment", "", nil, 200)
		return token, orderID
	}
	// A1 is paid late but nobody took it: kept. A2 is paid late after someone else took it: refunded,
	// although the ticket type still had a ticket left.
	keptToken, kept := pay("ada@example.com", v.seats["Stalls A1"])
	a.expire(kept)
	a.webhook("signed", "evt_kept", "payment_intent.succeeded", "pi_"+kept)
	if got := a.expect("GET", "/public/orders/"+keptToken, "", nil, 200); got["status"] != "confirmed" || len(a.orderTickets(keptToken)) != 1 {
		t.Fatalf("kept = %v", got)
	}

	_, slow := pay("bea@example.com", v.seats["Stalls A2"])
	a.expire(slow)
	_, fast := pay("cem@example.com", v.seats["Stalls A2"])
	a.webhook("signed", "evt_fast", "payment_intent.succeeded", "pi_"+fast)
	a.webhook("signed", "evt_slow", "payment_intent.succeeded", "pi_"+slow)
	var status string
	if err := a.pool.QueryRow(t.Context(), "SELECT status FROM orders WHERE id = $1", slow).Scan(&status); err != nil || status != "refunded" {
		t.Fatalf("slow order = %q, %v", status, err)
	}
	if len(stripe.refunds) != 1 || stripe.refunds[0].intent != "pi_"+slow {
		t.Fatalf("refunds = %+v", stripe.refunds)
	}
}

func TestSoldSeatsKeepTheirMap(t *testing.T) {
	a := newTestAPI(t)
	v := a.seatedVenue(map[string][]map[string]any{"Stalls": seatRows(2, "A"), "Circle": seatRows(2, "A")})
	e := a.seatedEvent(v, map[string]any{"name": "Stalls", "price_minor": 0, "quantity": 4, "max_per_order": 2, "sections": []string{"Stalls"}})
	sections := v.base + "/venues/" + v.id + "/sections/"
	a.expect("POST", "/public/events/"+e.slug+"/orders", "", seatOrder("ada@example.com", e.types["Stalls"], v.seats["Stalls A1"]), 201)

	// A sold seat can't be left out, but the section can be renamed and redrawn around it.
	if got := a.expect("PUT", sections+v.sections["Stalls"], v.owner, map[string]any{"name": "Stalls", "seats": seatRows(2, "B")}, 409); errorCode(got) != "in_use" {
		t.Fatalf("got = %v", got)
	}
	a.expect("PUT", sections+v.sections["Stalls"], v.owner, map[string]any{"name": "Parkett", "seats": seatRows(3, "A")}, 200)
	if got := a.expect("DELETE", sections+v.sections["Stalls"], v.owner, nil, 409); errorCode(got) != "in_use" {
		t.Fatalf("got = %v", got)
	}

	// The ticket type's sections stay once it has orders, and the event stays at the venue.
	typePath := e.base + "/events/" + e.id + "/ticket-types/" + e.types["Stalls"]
	body := map[string]any{"name": "Stalls", "price_minor": 0, "quantity": 4, "max_per_order": 2, "section_ids": []string{v.sections["Circle"]}}
	if got := a.expect("PUT", typePath, v.owner, body, 422); field(got, "section_ids") != "has_orders" {
		t.Fatalf("got = %v", got)
	}
	body["section_ids"] = []string{v.sections["Stalls"]}
	a.expect("PUT", typePath, v.owner, body, 200)
	other := a.expect("POST", v.base+"/venues", v.owner, map[string]any{"name": "Hafenhalle", "address": "Kai 2", "city": "Hamburg", "country": "DE"}, 201)["id"].(string)
	event := a.expect("GET", e.base+"/events/"+e.id, v.owner, nil, 200)
	event["venue_id"] = other
	if got := a.expect("PUT", e.base+"/events/"+e.id, v.owner, event, 422); field(got, "venue_id") != "has_seats" {
		t.Fatalf("got = %v", got)
	}

	// Sections must be the venue's.
	otherSection := a.expect("POST", v.base+"/venues/"+other+"/sections", v.owner, map[string]any{"name": "Floor", "seats": seatRows(1, "A")}, 201)["id"]
	newType := map[string]any{"name": "Floor", "price_minor": 0, "quantity": 1, "max_per_order": 1, "section_ids": []any{otherSection}}
	if got := a.expect("POST", e.base+"/events/"+e.id+"/ticket-types", v.owner, newType, 422); field(got, "section_ids") != "invalid" {
		t.Fatalf("got = %v", got)
	}
}

func TestARushOnOneSeatSellsItOnce(t *testing.T) {
	a := newTestAPI(t)
	a.server.OrderLimit.Limit = 1000
	v := a.seatedVenue(map[string][]map[string]any{"Stalls": seatRows(10, "A")})
	e := a.seatedEvent(v, map[string]any{"name": "Stalls", "price_minor": 0, "quantity": 10, "max_per_order": 2, "sections": []string{"Stalls"}})
	path := "/public/events/" + e.slug + "/orders"
	// Everyone wants A5, half of them with A6 as well.
	a5, a6 := v.seats["Stalls A5"], v.seats["Stalls A6"]
	var mu sync.Mutex
	var wg sync.WaitGroup
	sold := 0
	for i := range 150 {
		wg.Go(func() {
			seats := []string{a5}
			if i%2 == 0 {
				seats = append(seats, a6)
			}
			status, raw := a.send("POST", path, "", seatOrder(fmt.Sprintf("rush%d@example.com", i), e.types["Stalls"], seats...))
			var body map[string]any
			_ = json.Unmarshal(raw, &body)
			mu.Lock()
			defer mu.Unlock()
			switch {
			case status == 201:
				sold++
			case status != 422 || field(body, a5) != "taken":
				t.Errorf("status %d: %v", status, body)
			}
		})
	}
	wg.Wait()
	var tickets int
	if err := a.pool.QueryRow(t.Context(), "SELECT count(*) FROM tickets WHERE seat_id = $1", a5).Scan(&tickets); err != nil {
		t.Fatal(err)
	}
	if sold != 1 || tickets != 1 {
		t.Fatalf("%d orders and %d tickets for one seat", sold, tickets)
	}
}
