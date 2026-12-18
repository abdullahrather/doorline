package httpapi

import (
	"encoding/csv"
	"strings"
	"testing"
	"time"
)

// buyer is an order for quantity tickets of one type, from someone with this name.
func buyer(name, email, ticketType string, quantity int) map[string]any {
	return map[string]any{"email": email, "name": name, "locale": "en", "items": []map[string]any{{"ticket_type_id": ticketType, "quantity": quantity}}}
}

// download fetches a CSV export and reads its rows, checking it is a UTF-8 attachment.
func (a *testAPI) download(path, token string) [][]string {
	a.t.Helper()
	status, raw := a.send("GET", path, token, nil)
	if status != 200 {
		a.t.Fatalf("GET %s: %d %s", path, status, raw)
	}
	text, ok := strings.CutPrefix(string(raw), "\uFEFF")
	if !ok {
		a.t.Fatalf("no byte order mark: %q", raw[:min(len(raw), 20)])
	}
	rows, err := csv.NewReader(strings.NewReader(text)).ReadAll()
	if err != nil {
		a.t.Fatal(err)
	}
	return rows
}

func TestExportsListOrdersAndAttendees(t *testing.T) {
	a := newTestAPI(t)
	e := a.publishedEvent(
		map[string]any{"name": "Guest list", "price_minor": 0, "quantity": 10, "max_per_order": 4},
		map[string]any{"name": "Standing", "price_minor": 2500, "quantity": 5, "max_per_order": 4},
	)
	orders := "/public/events/" + e.slug + "/orders"
	a.expect("POST", orders, "", buyer("Ida Krüger", "ida@example.com", e.types["Guest list"], 2), 201)
	paid := a.expect("POST", orders, "", buyer("=HYPERLINK(\"http://evil.test\")", "eve@example.com", e.types["Standing"], 2), 201)["order"].(map[string]any)["id"].(string)
	a.expect("POST", orders, "", buyer("Unpaid Ulla", "ulla@example.com", e.types["Standing"], 1), 201)
	a.confirm(paid)
	if _, err := a.pool.Exec(t.Context(), "UPDATE orders SET refunded_minor = 1000 WHERE id = $1", paid); err != nil {
		t.Fatal(err)
	}
	entrance := a.expect("POST", e.base+"/events/"+e.id+"/entrances", e.owner, map[string]any{"name": "Main gate", "ticket_type_ids": []string{}}, 201)["id"]
	list, _ := a.doorList(e, e.owner)
	first := list["tickets"].([]any)[0].(map[string]any)
	scannedAt := time.Date(2026, 12, 1, 18, 30, 0, 0, time.UTC)
	a.sync(e, e.owner, "phone-a", 0, scan(first, scannedAt, entrance))

	rows := a.download(e.base+"/events/"+e.id+"/exports/orders.csv", e.owner)
	if strings.Join(rows[0], ",") != "order_id,created_at,confirmed_at,status,name,email,items,promo_code,discount,total,refunded,tax,currency" {
		t.Fatalf("header = %v", rows[0])
	}
	if len(rows) != 3 {
		t.Fatalf("an unpaid order is listed, or a paid one is missing: %v", rows)
	}
	ida, eve := rows[1], rows[2]
	if ida[4] != "Ida Krüger" || ida[6] != "2 × Guest list" || ida[9] != "0.00" || ida[12] != "EUR" || !strings.HasSuffix(ida[1], "+01:00") {
		t.Errorf("free order = %v", ida)
	}
	// A name that would run as a formula in a spreadsheet is written as text.
	if eve[4] != "'=HYPERLINK(\"http://evil.test\")" || eve[9] != "50.00" || eve[10] != "10.00" || eve[3] != "confirmed" {
		t.Errorf("paid order = %v", eve)
	}

	rows = a.download(e.base+"/events/"+e.id+"/exports/attendees.csv", e.owner)
	if strings.Join(rows[0], ",") != "ticket_id,ticket_type,status,name,email,order_id,checked_in_at,entrance,section,row,seat" || len(rows) != 5 {
		t.Fatalf("attendees = %v", rows)
	}
	checked := 0
	for _, row := range rows[1:] {
		if row[0] == first["id"] {
			checked++
			if row[6] != "2026-12-01T19:30:00+01:00" || row[7] != "Main gate" {
				t.Errorf("checked-in ticket = %v", row)
			}
		}
	}
	if checked != 1 {
		t.Errorf("checked-in ticket listed %d times", checked)
	}

	stranger := a.signUpVerified("stranger@example.com", "stranger password")
	for _, file := range []string{"orders.csv", "attendees.csv"} {
		path := e.base + "/events/" + e.id + "/exports/" + file
		if status, _ := a.send("GET", path, stranger, nil); status != 404 {
			t.Errorf("%s for a stranger: %d", file, status)
		}
		if status, _ := a.send("GET", path, "", nil); status != 401 {
			t.Errorf("%s without a token: %d", file, status)
		}
	}
}

// manyTickets gives the event's first ticket type n confirmed one-ticket orders, made straight
// in the database: more than the order limit lets a test buy.
func (a *testAPI) manyTickets(e saleEvent, n int) {
	a.t.Helper()
	var ticketType string
	for _, id := range e.types {
		ticketType = id
	}
	if _, err := a.pool.Exec(a.t.Context(), `
		WITH o AS (
			INSERT INTO orders (event_id, token_hash, email, name, locale, currency, total_minor, status, expires_at, confirmed_at)
			SELECT $1, sha256(gen_random_uuid()::text::bytea), 'guest' || n || '@example.com', 'Guest ' || n, 'en', 'EUR', 0, 'confirmed', now(), now()
			FROM generate_series(1, $3::int) n RETURNING id)
		INSERT INTO tickets (order_id, event_id, ticket_type_id) SELECT o.id, $1, $2 FROM o`,
		e.id, ticketType, n); err != nil {
		a.t.Fatal(err)
	}
}

func TestAttendeeExportReadsInBatches(t *testing.T) {
	a := newTestAPI(t)
	e := a.publishedEvent(map[string]any{"name": "Guest list", "price_minor": 0, "quantity": 2000, "max_per_order": 4})
	a.manyTickets(e, exportPage+5)
	rows := a.download(e.base+"/events/"+e.id+"/exports/attendees.csv", e.owner)
	seen := map[string]bool{}
	for _, row := range rows[1:] {
		seen[row[0]] = true
	}
	if len(rows) != exportPage+6 || len(seen) != exportPage+5 {
		t.Fatalf("%d rows, %d tickets", len(rows), len(seen))
	}
}

func TestAttendeeListSearchesAndPages(t *testing.T) {
	a := newTestAPI(t)
	e := a.publishedEvent(map[string]any{"name": "Guest list", "price_minor": 0, "quantity": 200, "max_per_order": 4})
	orders := "/public/events/" + e.slug + "/orders"
	a.expect("POST", orders, "", buyer("Mia Hoffmann", "mia@example.com", e.types["Guest list"], 2), 201)
	a.expect("POST", orders, "", buyer("Leon 100% Becker", "leon_b@example.com", e.types["Guest list"], 1), 201)
	list := e.base + "/events/" + e.id + "/attendees"

	names := func(page map[string]any) []string {
		var got []string
		for _, at := range page["attendees"].([]any) {
			got = append(got, at.(map[string]any)["name"].(string))
		}
		return got
	}
	if got := names(a.expect("GET", list+"?q=HOFF", e.owner, nil, 200)); len(got) != 2 || got[0] != "Mia Hoffmann" {
		t.Errorf("search by name, any case: %v", got)
	}
	if got := names(a.expect("GET", list+"?q=leon_b%40", e.owner, nil, 200)); len(got) != 1 {
		t.Errorf("search by email: %v", got)
	}
	// % and _ are themselves, not wildcards.
	if got := names(a.expect("GET", list+"?q=%25", e.owner, nil, 200)); len(got) != 1 || got[0] != "Leon 100% Becker" {
		t.Errorf("search for %%: %v", got)
	}
	if got := names(a.expect("GET", list+"?q=e_n", e.owner, nil, 200)); len(got) != 0 {
		t.Errorf("_ matched any letter: %v", got)
	}

	a.manyTickets(e, 60)
	seen := map[string]bool{}
	pages := 0
	for next := ""; ; pages++ {
		page := a.expect("GET", list+next, e.owner, nil, 200)
		for _, at := range page["attendees"].([]any) {
			seen[at.(map[string]any)["ticket_id"].(string)] = true
		}
		if page["next"] == nil {
			break
		}
		next = "?after=" + page["next"].(string)
	}
	if pages != 1 || len(seen) != 63 {
		t.Errorf("%d pages after the first, %d tickets", pages, len(seen))
	}

	stranger := a.signUpVerified("stranger@example.com", "stranger password")
	a.expect("GET", list, stranger, nil, 404)
}

func TestAttendeesShowTheirSeats(t *testing.T) {
	a := newTestAPI(t)
	v := a.seatedVenue(map[string][]map[string]any{"Stalls": seatRows(2, "A")})
	e := a.seatedEvent(v,
		map[string]any{"name": "Stalls seat", "price_minor": 0, "quantity": 2, "max_per_order": 2, "sections": []string{"Stalls"}},
		map[string]any{"name": "Standing", "price_minor": 0, "quantity": 5, "max_per_order": 2},
	)
	a.expect("POST", "/public/events/"+e.slug+"/orders", "", seatOrder("ada@example.com", e.types["Stalls seat"], v.seats["Stalls A2"]), 201)
	a.expect("POST", "/public/events/"+e.slug+"/orders", "", buyer("Ben Standing", "ben@example.com", e.types["Standing"], 1), 201)

	seats := map[string]any{}
	for _, at := range a.expect("GET", e.base+"/events/"+e.id+"/attendees", e.owner, nil, 200)["attendees"].([]any) {
		at := at.(map[string]any)
		seats[at["ticket_type"].(string)] = at["seat"]
	}
	if seat, _ := seats["Stalls seat"].(map[string]any); seat["section"] != "Stalls" || seat["row"] != "A" || seat["number"] != "2" || seat["kind"] != "standard" {
		t.Errorf("seated attendee's seat = %v", seats["Stalls seat"])
	}
	if seat, listed := seats["Standing"]; !listed || seat != nil {
		t.Errorf("standing attendee's seat = %v (listed %v)", seat, listed)
	}

	rows := a.download(e.base+"/events/"+e.id+"/exports/attendees.csv", e.owner)
	got := map[string][]string{}
	for _, row := range rows[1:] {
		got[row[1]] = row[8:]
	}
	if strings.Join(got["Stalls seat"], "|") != "Stalls|A|2" || strings.Join(got["Standing"], "|") != "||" {
		t.Errorf("seat columns = %v", got)
	}
}
