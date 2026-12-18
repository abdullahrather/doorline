package httpapi

import (
	"bufio"
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"

	"github.com/abdullahrather/doorline/server/internal/db"
)

// confirm marks a pending order paid, as Stripe's webhook does, and issues its tickets.
func (a *testAPI) confirm(orderID string) {
	a.t.Helper()
	if _, err := a.pool.Exec(a.t.Context(), "UPDATE orders SET status = 'confirmed', confirmed_at = now() WHERE id = $1", orderID); err != nil {
		a.t.Fatal(err)
	}
	if err := db.New(a.pool).IssueTickets(a.t.Context(), uuid.MustParse(orderID)); err != nil {
		a.t.Fatal(err)
	}
}

func TestEventReportCountsSalesAndCheckIns(t *testing.T) {
	a := newTestAPI(t)
	e := a.publishedEvent(
		map[string]any{"name": "Guest list", "price_minor": 0, "quantity": 10, "max_per_order": 4},
		map[string]any{"name": "Standing", "price_minor": 2500, "quantity": 5, "max_per_order": 4},
	)
	guest, standing := e.types["Guest list"], e.types["Standing"]
	path := "/public/events/" + e.slug + "/orders"
	report := e.base + "/events/" + e.id + "/report"

	empty := a.expect("GET", report, e.owner, nil, 200)
	if totals := empty["totals"].(map[string]any); totals["capacity"] != float64(15) || totals["sold"] != float64(0) || len(empty["days"].([]any)) != 0 {
		t.Fatalf("empty = %v", empty)
	}

	a.expect("POST", path, "", order("ada@example.com", guest, 3), 201)
	paid := a.expect("POST", path, "", order("bea@example.com", standing, 2), 201)["order"].(map[string]any)["id"].(string)
	a.expect("POST", path, "", order("cem@example.com", standing, 1), 201) // waits to be paid
	a.confirm(paid)
	if _, err := a.pool.Exec(t.Context(), "UPDATE orders SET refunded_minor = 1000 WHERE id = $1", paid); err != nil {
		t.Fatal(err)
	}

	entrance := a.expect("POST", e.base+"/events/"+e.id+"/entrances", e.owner, map[string]any{"name": "Main gate", "ticket_type_ids": []string{}}, 201)["id"]
	list, _ := a.doorList(e, e.owner)
	tickets := list["tickets"].([]any)
	now := time.Now()
	a.sync(e, e.owner, "phone-a", 0,
		scan(tickets[0].(map[string]any), now, entrance),
		scan(tickets[1].(map[string]any), now, nil),
		scan(tickets[3].(map[string]any), now, entrance))

	got := a.expect("GET", report, e.owner, nil, 200)
	totals := got["totals"].(map[string]any)
	for name, want := range map[string]float64{"capacity": 15, "sold": 5, "held": 1, "checked_in": 3, "revenue_minor": 4000, "refunded_minor": 1000} {
		if totals[name] != want {
			t.Errorf("totals.%s = %v, want %v", name, totals[name], want)
		}
	}
	types := map[string]map[string]any{}
	for _, tt := range got["ticket_types"].([]any) {
		types[tt.(map[string]any)["name"].(string)] = tt.(map[string]any)
	}
	if g := types["Guest list"]; g["sold"] != float64(3) || g["held"] != float64(0) || g["revenue_minor"] != float64(0) || g["capacity"] != float64(10) {
		t.Errorf("guest list = %v", g)
	}
	if s := types["Standing"]; s["sold"] != float64(2) || s["held"] != float64(1) || s["revenue_minor"] != float64(5000) {
		t.Errorf("standing = %v", s)
	}
	checkedIn := types["Guest list"]["checked_in"].(float64) + types["Standing"]["checked_in"].(float64)
	if checkedIn != 3 {
		t.Errorf("checked in by type: %v", checkedIn)
	}

	berlin, _ := time.LoadLocation("Europe/Berlin")
	days := got["days"].([]any)
	if len(days) != 1 || days[0].(map[string]any)["date"] != time.Now().In(berlin).Format(time.DateOnly) ||
		days[0].(map[string]any)["tickets"] != float64(5) || days[0].(map[string]any)["revenue_minor"] != float64(4000) {
		t.Errorf("days = %v", days)
	}
	byEntrance := map[any]float64{}
	for _, c := range got["check_ins"].([]any) {
		byEntrance[c.(map[string]any)["entrance_id"]] += c.(map[string]any)["count"].(float64)
	}
	if byEntrance[entrance] != 2 || byEntrance[nil] != 1 {
		t.Errorf("check-ins by entrance = %v", byEntrance)
	}
	if ents := got["entrances"].([]any); len(ents) != 1 || ents[0].(map[string]any)["name"] != "Main gate" {
		t.Errorf("entrances = %v", ents)
	}

	stranger := a.signUpVerified("stranger@example.com", "stranger password")
	a.expect("GET", report, stranger, nil, 404)
}

// reportStream reads server-sent reports from a live stream.
type reportStream struct {
	t       *testing.T
	reports chan map[string]any
}

func (a *testAPI) followLive(url, token string) (*http.Response, *reportStream) {
	a.t.Helper()
	req, _ := http.NewRequestWithContext(a.t.Context(), "GET", url, nil)
	if token != "" {
		req.Header.Set("Authorization", "Bearer "+token)
	}
	res, err := http.DefaultClient.Do(req)
	if err != nil {
		a.t.Fatal(err)
	}
	a.t.Cleanup(func() { _ = res.Body.Close() })
	stream := &reportStream{t: a.t, reports: make(chan map[string]any, 10)}
	if res.StatusCode == 200 {
		go func() {
			lines := bufio.NewScanner(res.Body)
			lines.Buffer(nil, 1<<20)
			for lines.Scan() {
				if data, ok := strings.CutPrefix(lines.Text(), "data: "); ok {
					var report map[string]any
					_ = json.Unmarshal([]byte(data), &report)
					stream.reports <- report
				}
			}
			close(stream.reports)
		}()
	}
	return res, stream
}

func (s *reportStream) next(within time.Duration) map[string]any {
	s.t.Helper()
	select {
	case r, ok := <-s.reports:
		if !ok {
			s.t.Fatal("the stream ended")
		}
		return r
	case <-time.After(within):
		s.t.Fatalf("no report within %v", within)
		return nil
	}
}

// ends waits for the server to end the stream, with no report before it.
func (s *reportStream) ends(within time.Duration) {
	s.t.Helper()
	select {
	case r, ok := <-s.reports:
		if ok {
			s.t.Fatalf("a report instead of the end: %v", r)
		}
	case <-time.After(within):
		s.t.Fatalf("the stream still runs after %v", within)
	}
}

func TestLiveReportFollowsChanges(t *testing.T) {
	a := newTestAPI(t)
	e := a.publishedEvent(map[string]any{"name": "Guest list", "price_minor": 0, "quantity": 10, "max_per_order": 4})
	server := httptest.NewServer(a.handler)
	// A cleanup, not a defer: it runs after the test's context ends, which closes the open streams.
	t.Cleanup(server.Close)
	live := server.URL + e.base + "/events/" + e.id + "/live"

	if res, _ := a.followLive(live, ""); res.StatusCode != 401 {
		t.Fatalf("no token: %d", res.StatusCode)
	}
	stranger := a.signUpVerified("stranger@example.com", "stranger password")
	if res, _ := a.followLive(live, stranger); res.StatusCode != 404 {
		t.Fatalf("a stranger: %d", res.StatusCode)
	}
	if res, _ := a.followLive(server.URL+e.base+"/events/"+uuid.NewString()+"/live", e.owner); res.StatusCode != 404 {
		t.Fatalf("unknown event: %d", res.StatusCode)
	}

	res, stream := a.followLive(live, e.owner)
	if res.StatusCode != 200 || res.Header.Get("Content-Type") != "text/event-stream" {
		t.Fatalf("status %d, %s", res.StatusCode, res.Header.Get("Content-Type"))
	}
	if first := stream.next(2 * time.Second); first["totals"].(map[string]any)["sold"] != float64(0) {
		t.Fatalf("first = %v", first)
	}
	// Three orders at once: the dashboard hears of them, in at most two reports a second apart.
	for _, email := range []string{"ada@example.com", "bea@example.com", "cem@example.com"} {
		a.expect("POST", "/public/events/"+e.slug+"/orders", "", order(email, e.types["Guest list"], 1), 201)
	}
	sold := stream.next(3 * time.Second)["totals"].(map[string]any)["sold"]
	if sold != float64(3) {
		sold = stream.next(3 * time.Second)["totals"].(map[string]any)["sold"]
	}
	if sold != float64(3) {
		t.Fatalf("sold = %v", sold)
	}

	// Once the owner logs out, the next change ends the stream instead of reporting it.
	a.expect("POST", "/auth/logout", e.owner, nil, 204)
	a.expect("POST", "/public/events/"+e.slug+"/orders", "", order("dan@example.com", e.types["Guest list"], 1), 201)
	stream.ends(3 * time.Second)
}

func TestLiveReportEndsWhenTheMemberLeaves(t *testing.T) {
	a := newTestAPI(t)
	e := a.publishedEvent(map[string]any{"name": "Guest list", "price_minor": 0, "quantity": 10, "max_per_order": 4})
	server := httptest.NewServer(a.handler)
	t.Cleanup(server.Close)
	kai := a.signUpVerified("kai@example.com", "kai password")
	a.join(e.owner, strings.TrimPrefix(e.base, "/organisations/"), "kai@example.com", kai, "door_staff")
	kaiID := a.expect("GET", "/me", kai, nil, 200)["id"].(string)

	_, stream := a.followLive(server.URL+e.base+"/events/"+e.id+"/live", kai)
	stream.next(2 * time.Second)
	a.expect("DELETE", e.base+"/members/"+kaiID, e.owner, nil, 204)
	a.expect("POST", "/public/events/"+e.slug+"/orders", "", order("ada@example.com", e.types["Guest list"], 1), 201)
	stream.ends(3 * time.Second)
}

func TestShutdownEndsLiveStreams(t *testing.T) {
	a := newTestAPI(t)
	e := a.publishedEvent(map[string]any{"name": "Guest list", "price_minor": 0, "quantity": 10, "max_per_order": 4})
	server := httptest.NewUnstartedServer(a.handler)
	server.Config.RegisterOnShutdown(a.server.EndStreams)
	server.Start()
	t.Cleanup(server.Close)

	_, stream := a.followLive(server.URL+e.base+"/events/"+e.id+"/live", e.owner)
	stream.next(2 * time.Second)
	ctx, cancel := context.WithTimeout(t.Context(), 3*time.Second)
	defer cancel()
	if err := server.Config.Shutdown(ctx); err != nil {
		t.Fatalf("shutdown: %v", err)
	}
	stream.ends(time.Second)
}
