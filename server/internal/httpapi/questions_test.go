package httpapi

import (
	"context"
	"encoding/json"
	"fmt"
	"slices"
	"strings"
	"testing"

	"github.com/abdullahrather/doorline/server/internal/ai"
	"github.com/abdullahrather/doorline/server/internal/db"
)

func question(text string) map[string]any {
	return map[string]any{"turns": []map[string]any{{"from": "person", "text": text}}}
}

func TestAskAboutSalesStreams(t *testing.T) {
	a := newTestAPI(t)
	e := a.publishedEvent(freeTicket)
	var asked ai.Conversation
	model := &fakeModel{chat: func(_ context.Context, c ai.Conversation, emit func(ai.Event)) error {
		asked = c
		emit(ai.Event{Tool: "event_report"})
		emit(ai.Event{Text: "Ten\ntickets."})
		return nil
	}}
	a.server.AI = model
	status, body := a.send("POST", e.base+"/questions", e.owner, map[string]any{"turns": []map[string]any{
		{"from": "person", "text": "How many?"}, {"from": "model", "text": "Nine."}, {"from": "person", "text": " And now? "},
	}})
	want := "event: lookup\ndata: {\"name\":\"event_report\"}\n\nevent: text\ndata: {\"text\":\"Ten\\ntickets.\"}\n\nevent: done\ndata: {}\n\n"
	if status != 200 || string(body) != want {
		t.Fatalf("%d %q", status, body)
	}
	if len(asked.Turns) != 3 || asked.Turns[0].Model || !asked.Turns[1].Model || asked.Turns[2].Text != "And now?" {
		t.Fatalf("turns = %+v", asked.Turns)
	}
	if !strings.Contains(asked.System, `"Night Owl Concerts"`) || strings.Contains(asked.System, "%!") {
		t.Fatalf("instructions = %s", asked.System)
	}

	for want, err := range map[string]error{"refused": ai.ErrRefused, "ai_unavailable": ai.ErrUnavailable} {
		model.chat = func(_ context.Context, _ ai.Conversation, emit func(ai.Event)) error {
			emit(ai.Event{Text: "Te"})
			return err
		}
		if _, body := a.send("POST", e.base+"/questions", e.owner, question("How many?")); !strings.HasSuffix(string(body), "event: failed\ndata: {\"code\":\""+want+"\"}\n\n") {
			t.Errorf("%s: %q", want, body)
		}
	}
	a.expect("POST", e.base+"/questions", e.owner, question("How many?"), 429) // the 4th in the hour
}

func TestAskAboutSalesChecks(t *testing.T) {
	a := newTestAPI(t)
	e := a.publishedEvent(freeTicket)
	path := e.base + "/questions"
	if body := a.expect("POST", path, e.owner, question("How many?"), 503); errorCode(body) != "ai_off" {
		t.Fatalf("body = %v", body)
	}
	a.server.AI = &fakeModel{chat: func(context.Context, ai.Conversation, func(ai.Event)) error {
		t.Error("the model was asked")
		return nil
	}}
	door := a.signUpVerified("door@example.com", "door password")
	a.join(e.owner, strings.TrimPrefix(e.base, "/organisations/"), "door@example.com", door, "door_staff")
	stranger := a.signUpVerified("lee@example.com", "stranger password")
	a.expect("POST", path, "", question("How many?"), 401)
	a.expect("POST", path, door, question("How many?"), 403)
	a.expect("POST", path, stranger, question("How many?"), 404)
	a.expect("POST", "/organisations/nonsense/questions", e.owner, question("How many?"), 404)

	person, model := map[string]any{"from": "person", "text": "a"}, map[string]any{"from": "model", "text": "b"}
	var long []map[string]any
	for range 11 {
		long = append(long, person, model)
	}
	for name, tt := range map[string]struct {
		turns       []map[string]any
		field, code string
	}{
		"none":                {nil, "turns", "required"},
		"too many":            {append(long, person), "turns", "too_long"},
		"ends with an answer": {[]map[string]any{person, model}, "turns", "invalid"},
		"two questions":       {[]map[string]any{person, person, person}, "turns", "invalid"},
		"blank":               {[]map[string]any{{"from": "person", "text": " "}}, "text", "required"},
		"too long":            {[]map[string]any{{"from": "person", "text": strings.Repeat("ü", 2001)}}, "text", "too_long"},
	} {
		if body := a.expect("POST", path, e.owner, map[string]any{"turns": tt.turns}, 422); field(body, tt.field) != tt.code {
			t.Errorf("%s: %v", name, body)
		}
	}
}

func TestTheModelSeesOnlyTheOwnOrganisation(t *testing.T) {
	a := newTestAPI(t)
	e := a.publishedEvent(map[string]any{"name": "Guest list", "price_minor": 0, "quantity": 10, "max_per_order": 4})
	a.freeOrder(e, "ada@example.com", 3)
	a.promoCode(e, map[string]any{"code": "EARLY", "percent_off": 10})

	stranger := a.signUpVerified("lee@example.com", "stranger password")
	other := "/organisations/" + a.createOrganisation(stranger, "Other Nights")

	var instructions string
	// ask returns what the model gets for a question in an organisation: the events in its
	// instructions, and the report tool.
	ask := func(base, token string) (events []map[string]any, report func(string) string) {
		a.server.AI = &fakeModel{chat: func(_ context.Context, c ai.Conversation, _ func(ai.Event)) error {
			instructions = c.System
			if err := json.Unmarshal([]byte(c.System[strings.LastIndex(c.System, "\n"):]), &events); err != nil {
				t.Errorf("no events in %s", c.System)
			}
			report = func(input string) string {
				text, err := c.Tools[0].Run(context.Background(), json.RawMessage(input))
				if err != nil {
					t.Fatal(err)
				}
				return text
			}
			return nil
		}}
		a.send("POST", base+"/questions", token, question("How many?"))
		return events, report
	}

	events, read := ask(e.base, e.owner)
	if len(events) != 1 {
		t.Fatalf("events = %v", events)
	}
	if got := events[0]; got["id"] != e.id || got["name"] != "Summer Jazz" || got["tickets_sold"] != 3.0 || got["tickets_on_offer"] != 10.0 || got["revenue"] != "0.00 EUR" || got["city"] != "Hamburg" {
		t.Fatalf("event = %v", got)
	}
	if want := `"by_tickets_sold":[{"event":"Summer Jazz","place":1,`; !strings.Contains(instructions, want) {
		t.Fatalf("no ranking in %s", instructions)
	}
	report := read(`{"event_id":"` + e.id + `"}`)
	var figures struct {
		Totals     map[string]any   `json:"totals"`
		Types      []map[string]any `json:"ticket_types"`
		Days       []map[string]any `json:"sales_by_day"`
		PromoCodes []map[string]any `json:"promo_codes"`
	}
	if err := json.Unmarshal([]byte(report), &figures); err != nil {
		t.Fatal(err)
	}
	if figures.Totals["tickets_sold"] != 3.0 || figures.Types[0]["name"] != "Guest list" || len(figures.Days) != 1 || figures.Days[0]["tickets"] != 3.0 ||
		figures.PromoCodes[0]["code"] != "EARLY" || figures.PromoCodes[0]["discount"] != "10%" {
		t.Fatalf("report = %s", report)
	}
	if strings.Contains(report, "ada@example.com") || strings.Contains(report, "Ada") {
		t.Fatalf("a buyer is in the report: %s", report)
	}

	events, read = ask(other, stranger)
	if len(events) != 0 {
		t.Fatalf("another organisation's events: %v", events)
	}
	for _, input := range []string{`{"event_id":"` + e.id + `"}`, `{"event_id":"x"}`, `[]`} {
		if got := read(input); !strings.HasPrefix(got, "There is no event with this id.") {
			t.Fatalf("%s: %s", input, got)
		}
	}
}

func TestEventsAreRankedForTheModel(t *testing.T) {
	event := func(name, currency string, sold, revenue int64) db.ReportEventsRow {
		return db.ReportEventsRow{Event: db.Event{Name: name, Currency: currency, TimeZone: "Europe/Berlin"}, Sold: sold, RevenueMinor: revenue}
	}
	// places reads a ranking as "place name value".
	places := func(ranking any) (lines []string) {
		for _, p := range ranking.([]map[string]any) {
			lines = append(lines, fmt.Sprint(p["place"], " ", p["event"], " ", p["value"]))
		}
		return lines
	}

	got := rankEvents([]db.ReportEventsRow{
		event("Quiz", "EUR", 0, 0), event("Comedy", "EUR", 247, 500000), event("Fair", "EUR", 392, 300000),
		event("Jazz", "CHF", 482, 900000), event("Strings", "EUR", 247, 700000),
	})
	if want := []string{"1 Jazz 482", "2 Fair 392", "3 Comedy 247", "3 Strings 247"}; !slices.Equal(places(got["by_tickets_sold"]), want) {
		t.Errorf("by tickets sold = %v", places(got["by_tickets_sold"]))
	}
	// Revenue in different currencies isn't compared.
	revenue := got["by_revenue"].(map[string]any)
	if want := []string{"1 Strings 7000.00 EUR", "2 Comedy 5000.00 EUR", "3 Fair 3000.00 EUR"}; !slices.Equal(places(revenue["EUR"]), want) {
		t.Errorf("by revenue in EUR = %v", places(revenue["EUR"]))
	}
	if want := []string{"1 Jazz 9000.00 CHF"}; !slices.Equal(places(revenue["CHF"]), want) {
		t.Errorf("by revenue in CHF = %v", places(revenue["CHF"]))
	}

	many := make([]db.ReportEventsRow, maxRankedEvents+5)
	for i := range many {
		many[i] = event("Night", "EUR", int64(i+1), 100)
	}
	if n := len(places(rankEvents(many)["by_tickets_sold"])); n != maxRankedEvents {
		t.Errorf("%d events ranked", n)
	}
}
