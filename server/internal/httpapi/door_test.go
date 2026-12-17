package httpapi

import (
	"encoding/base64"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/google/uuid"
)

func vip() map[string]any {
	return map[string]any{"name": "VIP", "price_minor": 0, "quantity": 10, "max_per_order": 4}
}

// doorList reads the event's door list, and its tickets by id.
func (a *testAPI) doorList(e saleEvent, token string) (map[string]any, map[string]map[string]any) {
	a.t.Helper()
	list := a.expect("GET", e.base+"/events/"+e.id+"/door", token, nil, 200)
	byID := map[string]map[string]any{}
	for _, t := range list["tickets"].([]any) {
		byID[t.(map[string]any)["id"].(string)] = t.(map[string]any)
	}
	return list, byID
}

func scan(ticket map[string]any, at time.Time, entrance any) map[string]any {
	s := map[string]any{"id": uuid.NewString(), "ticket_id": ticket["id"], "version": ticket["version"], "scanned_at": at}
	if entrance != nil {
		s["entrance_id"] = entrance
	}
	return s
}

func (a *testAPI) sync(e saleEvent, token, device string, cursor any, scans ...map[string]any) map[string]any {
	a.t.Helper()
	if scans == nil {
		scans = []map[string]any{}
	}
	return a.expect("POST", e.base+"/events/"+e.id+"/door/scans", token, map[string]any{"device_id": device, "cursor": cursor, "scans": scans}, 200)
}

func results(sync map[string]any) []string {
	out := []string{}
	for _, r := range sync["results"].([]any) {
		out = append(out, r.(map[string]any)["result"].(string))
	}
	return out
}

func TestOrganisersSetUpEntrances(t *testing.T) {
	a := newTestAPI(t)
	e := a.publishedEvent(guestList(), vip())
	path := e.base + "/events/" + e.id + "/entrances"

	main := a.expect("POST", path, e.owner, map[string]any{"name": " Main door ", "ticket_type_ids": []string{}}, 201)
	side := a.expect("POST", path, e.owner, map[string]any{"name": "VIP lounge", "ticket_type_ids": []string{e.types["VIP"], e.types["VIP"]}}, 201)
	if main["name"] != "Main door" || len(main["ticket_type_ids"].([]any)) != 0 {
		t.Fatalf("main = %v", main)
	}
	if ids := side["ticket_type_ids"].([]any); len(ids) != 1 || ids[0] != e.types["VIP"] {
		t.Fatalf("side = %v", side)
	}
	for _, c := range []struct {
		body        map[string]any
		field, want string
	}{
		{map[string]any{"name": "main door", "ticket_type_ids": []string{}}, "", ""},
		{map[string]any{"name": "Main door", "ticket_type_ids": []string{}}, "name", "taken"},
		{map[string]any{"name": " ", "ticket_type_ids": []string{}}, "name", "required"},
		{map[string]any{"name": strings.Repeat("x", 81), "ticket_type_ids": []string{}}, "name", "too_long"},
		{map[string]any{"name": "Back", "ticket_type_ids": []string{uuid.NewString()}}, "ticket_type_ids", "invalid"},
	} {
		if c.field == "" {
			a.expect("POST", path, e.owner, c.body, 201) // names differ in case
			continue
		}
		body := a.expect("POST", path, e.owner, c.body, 422)
		if got := body["fields"].(map[string]any)[c.field]; got != c.want {
			t.Errorf("%v: %s = %v, want %s", c.body, c.field, got, c.want)
		}
	}
	// A failed change leaves nothing behind.
	if list := a.list(path, e.owner); len(list) != 3 {
		t.Fatalf("list = %v", list)
	}

	// Changing one renames it and replaces the ticket types it admits.
	one := path + "/" + side["id"].(string)
	changed := a.expect("PUT", one, e.owner, map[string]any{"name": "Side door", "ticket_type_ids": []string{e.types["Guest list"]}}, 200)
	if changed["name"] != "Side door" || changed["ticket_type_ids"].([]any)[0] != e.types["Guest list"] {
		t.Fatalf("changed = %v", changed)
	}
	a.expect("PUT", one, e.owner, map[string]any{"name": "Main door", "ticket_type_ids": []string{}}, 422)
	a.expect("PUT", path+"/"+e.id, e.owner, map[string]any{"name": "Nowhere", "ticket_type_ids": []string{}}, 404)

	// Door staff see the entrances but can't change them.
	door := a.signUpVerified("door@example.com", "door password")
	a.join(e.owner, strings.TrimPrefix(e.base, "/organisations/"), "door@example.com", door, "door_staff")
	if list := a.list(path, door); len(list) != 3 || list[0]["name"] != "Main door" || list[1]["name"] != "Side door" {
		t.Fatalf("list = %v", list)
	}
	a.expect("POST", path, door, map[string]any{"name": "Door", "ticket_type_ids": []string{}}, 403)
	a.expect("PUT", one, door, map[string]any{"name": "Door", "ticket_type_ids": []string{}}, 403)
	a.expect("DELETE", one, door, nil, 403)

	a.expect("DELETE", one, e.owner, nil, 204)
	a.expect("DELETE", one, e.owner, nil, 404)

	// Someone outside the organisation finds nothing.
	stranger := a.signUpVerified("stranger@example.com", "stranger password")
	a.expect("GET", path, stranger, nil, 404)
	a.expect("GET", e.base+"/events/"+e.id+"/door", stranger, nil, 404)
}

func TestDoorListHasEverythingToCheckOffline(t *testing.T) {
	a := newTestAPI(t)
	e := a.publishedEvent(guestList())
	key := a.ticketKey(e, e.owner)
	buyer, _ := a.freeOrder(e, "ada@example.com", 2)
	sent := a.orderTickets(buyer)[0]["id"].(string)
	a.expect("POST", "/public/orders/"+buyer+"/tickets/"+sent+"/transfer", "", to("bea@example.com", "Bea Holder", "en"), 200)

	door := a.signUpVerified("door@example.com", "door password")
	a.join(e.owner, strings.TrimPrefix(e.base, "/organisations/"), "door@example.com", door, "door_staff")
	list, tickets := a.doorList(e, door)
	if list["ticket_key"].(map[string]any)["public_key"] != base64.RawURLEncoding.EncodeToString(key) || list["event"].(map[string]any)["id"] != e.id || list["cursor"] != float64(0) {
		t.Fatalf("list = %v", list)
	}
	if types := list["ticket_types"].([]any); len(types) != 1 || types[0].(map[string]any)["name"] != "Guest list" {
		t.Fatalf("types = %v", types)
	}
	if len(tickets) != 2 {
		t.Fatalf("tickets = %v", tickets)
	}
	for id, ticket := range tickets {
		want := map[string]any{"holder": "Ada Buyer", "version": float64(1), "status": "valid", "ticket_type_id": e.types["Guest list"]}
		if id == sent {
			want["holder"], want["version"] = "Bea Holder", float64(2)
		}
		for k, v := range want {
			if ticket[k] != v {
				t.Errorf("ticket %s: %s = %v, want %v", id, k, ticket[k], v)
			}
		}
	}
}

func TestScansCheckTicketsInOnce(t *testing.T) {
	a := newTestAPI(t)
	e := a.publishedEvent(guestList(), vip())
	a.freeOrder(e, "ada@example.com", 2)
	a.expect("POST", "/public/events/"+e.slug+"/orders", "", order("vic@example.com", e.types["VIP"], 1), 201)
	entrances := e.base + "/events/" + e.id + "/entrances"
	lounge := a.expect("POST", entrances, e.owner, map[string]any{"name": "VIP lounge", "ticket_type_ids": []string{e.types["VIP"]}}, 201)["id"]
	front := a.expect("POST", entrances, e.owner, map[string]any{"name": "Front", "ticket_type_ids": []string{}}, 201)["id"]
	door := a.signUpVerified("door@example.com", "door password")
	a.join(e.owner, strings.TrimPrefix(e.base, "/organisations/"), "door@example.com", door, "door_staff")
	_, tickets := a.doorList(e, door)
	var guest, guest2, vipTicket map[string]any
	for _, t := range tickets {
		switch {
		case t["ticket_type_id"] == e.types["VIP"]:
			vipTicket = t
		case guest == nil:
			guest = t
		default:
			guest2 = t
		}
	}
	now := time.Now().UTC().Truncate(time.Millisecond)

	// Device A lets the guest in at the front, offline; device B scanned them a minute earlier at
	// the lounge door, also offline, but B's scan is the wrong entrance. A's stands.
	early := scan(guest, now.Add(-2*time.Minute), lounge)
	if got := results(a.sync(e, door, "B", 0, early)); got[0] != "wrong_entrance" {
		t.Fatalf("B = %v", got)
	}
	late := scan(guest, now.Add(-time.Minute), front)
	first := a.sync(e, door, "A", 0, late, scan(vipTicket, now.Add(-time.Minute), lounge))
	if got := results(first); got[0] != "checked_in" || got[1] != "checked_in" {
		t.Fatalf("A = %v", first)
	}
	cursorA := first["cursor"]

	// Device B scanned guest at the front before A did, and syncs after: B's scan wins, and both
	// devices learn that the ticket is used.
	earlier := scan(guest, now.Add(-90*time.Second), front)
	second := a.sync(e, door, "B", 0, earlier)
	if got := results(second); got[0] != "checked_in" || len(second["check_ins"].([]any)) != 2 {
		t.Fatalf("B = %v", second)
	}
	again := a.sync(e, door, "A", cursorA, late)
	if got := again["results"].([]any)[0].(map[string]any); got["result"] != "already_used" || got["check_in"].(map[string]any)["scan_id"] != earlier["id"] ||
		got["check_in"].(map[string]any)["device_id"] != "B" {
		t.Fatalf("A again = %v", again)
	}
	if changes := again["check_ins"].([]any); len(changes) != 1 || changes[0].(map[string]any)["scan_id"] != earlier["id"] {
		t.Fatalf("A changes = %v", changes)
	}
	// Sending B's scan again gives the same answer, and nothing new since A's cursor.
	if got := results(a.sync(e, door, "B", 0, earlier)); got[0] != "checked_in" {
		t.Fatalf("B again = %v", got)
	}
	if quiet := a.sync(e, door, "A", again["cursor"]); len(quiet["check_ins"].([]any)) != 0 || quiet["cursor"] != again["cursor"] {
		t.Fatalf("quiet = %v", quiet)
	}

	// An old version, a stranger's ticket and a time ahead of the clock.
	old := scan(guest2, now, nil)
	old["version"] = 2
	unknown := map[string]any{"id": uuid.NewString(), "ticket_id": uuid.NewString(), "version": 1, "scanned_at": now}
	ahead := scan(guest2, now.Add(time.Hour), nil)
	last := a.sync(e, door, "C", 0, old, unknown, ahead)
	if got := results(last); got[0] != "invalid" || got[1] != "invalid" || got[2] != "checked_in" {
		t.Fatalf("C = %v", got)
	}
	at, _ := time.Parse(time.RFC3339Nano, last["results"].([]any)[2].(map[string]any)["check_in"].(map[string]any)["scanned_at"].(string))
	if at.After(time.Now()) {
		t.Fatalf("scanned_at = %v", at)
	}

	// Counts: all three tickets in, by type and by entrance.
	counts := a.expect("GET", e.base+"/events/"+e.id+"/door/counts", door, nil, 200)
	if counts["tickets"] != float64(3) || counts["checked_in"] != float64(3) {
		t.Fatalf("counts = %v", counts)
	}
	byEntrance := map[any]any{}
	for _, c := range counts["entrances"].([]any) {
		byEntrance[c.(map[string]any)["name"]] = c.(map[string]any)["checked_in"]
	}
	if byEntrance["VIP lounge"] != float64(1) || byEntrance["Front"] != float64(1) || byEntrance[nil] != float64(1) {
		t.Fatalf("by entrance = %v", byEntrance)
	}

	// The door list starts new devices off with every check-in.
	list, _ := a.doorList(e, door)
	if len(list["check_ins"].([]any)) != 3 || list["cursor"] != last["cursor"] {
		t.Fatalf("list = %v, last = %v", list["check_ins"], last["cursor"])
	}

	// Bad syncs.
	path := e.base + "/events/" + e.id + "/door/scans"
	for _, c := range []struct {
		body        map[string]any
		field, want string
	}{
		{map[string]any{"device_id": " ", "cursor": 0, "scans": []any{}}, "device_id", "required"},
		{map[string]any{"device_id": "A", "cursor": 0, "scans": make([]map[string]any, 501)}, "scans", "too_many"},
	} {
		body := a.expect("POST", path, door, c.body, 422)
		if got := body["fields"].(map[string]any)[c.field]; got != c.want {
			t.Errorf("%s = %v, want %s", c.field, got, c.want)
		}
	}
}

// Devices syncing at the same moment still agree on the earliest scan.
func TestConcurrentSyncsAgree(t *testing.T) {
	a := newTestAPI(t)
	e := a.publishedEvent(guestList())
	a.freeOrder(e, "ada@example.com", 4)
	_, tickets := a.doorList(e, e.owner)
	now := time.Now().UTC()

	var wg sync.WaitGroup
	devices := 8
	firstScan := map[string]string{}
	var scans [][]map[string]any
	for d := range devices {
		var batch []map[string]any
		for _, ticket := range tickets {
			s := scan(ticket, now.Add(-time.Duration(devices-d)*time.Second), nil)
			batch = append(batch, s)
			if d == 0 {
				firstScan[ticket["id"].(string)] = s["id"].(string)
			}
		}
		scans = append(scans, batch)
	}
	for d := devices - 1; d >= 0; d-- {
		wg.Go(func() {
			status, body := a.call("POST", e.base+"/events/"+e.id+"/door/scans", e.owner,
				map[string]any{"device_id": string(rune('A' + d)), "cursor": 0, "scans": scans[d]})
			if status != 200 {
				t.Errorf("device %d: %d %v", d, status, body)
			}
		})
	}
	wg.Wait()

	list, _ := a.doorList(e, e.owner)
	if len(list["check_ins"].([]any)) != 4 {
		t.Fatalf("check-ins = %v", list["check_ins"])
	}
	for _, c := range list["check_ins"].([]any) {
		c := c.(map[string]any)
		if c["scan_id"] != firstScan[c["ticket_id"].(string)] || c["device_id"] != "A" {
			t.Errorf("check-in = %v, want scan %s", c, firstScan[c["ticket_id"].(string)])
		}
	}
}

// A device that scanned offline at an entrance the organiser removed since still gets its scans in.
func TestScansAtARemovedEntranceStillCount(t *testing.T) {
	a := newTestAPI(t)
	e := a.publishedEvent(guestList())
	a.freeOrder(e, "ada@example.com", 2)
	entrances := e.base + "/events/" + e.id + "/entrances"
	side := a.expect("POST", entrances, e.owner, map[string]any{"name": "Side door", "ticket_type_ids": []string{}}, 201)["id"].(string)
	_, tickets := a.doorList(e, e.owner)
	var both []map[string]any
	for _, ticket := range tickets {
		both = append(both, ticket)
	}
	now := time.Now().UTC()
	atSide, atNone := scan(both[0], now.Add(-time.Minute), side), scan(both[1], now, nil)
	a.expect("DELETE", entrances+"/"+side, e.owner, nil, 204)

	got := a.sync(e, e.owner, "A", 0, atSide, atNone)
	if r := results(got); r[0] != "checked_in" || r[1] != "checked_in" {
		t.Fatalf("results = %v", got)
	}
	if c := got["results"].([]any)[0].(map[string]any)["check_in"].(map[string]any); c["entrance_id"] != nil {
		t.Fatalf("check-in = %v, want no entrance", c)
	}
}
