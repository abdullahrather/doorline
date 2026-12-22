package httpapi

import (
	"bytes"
	"context"
	"encoding/json"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/abdullahrather/doorline/server/internal/ai"
)

func TestAskAboutEvent(t *testing.T) {
	a := newTestAPI(t)
	e := a.publishedEvent(
		map[string]any{"name": "Standing", "price_minor": 2500, "quantity": 1234, "max_per_order": 4, "max_per_buyer": 6},
		map[string]any{"name": "Guest list", "price_minor": 0, "quantity": 2, "max_per_order": 2},
	)
	a.promoCode(e, map[string]any{"code": "EARLY", "percent_off": 10})
	a.freeOrder(e, "ada@example.com", 2)
	a.expect("PUT", e.base+"/events/"+e.id+"/translations/de", e.owner, map[string]any{"name": "Sommerjazz", "description": "Drei Bands."}, 200)
	var asked ai.Conversation
	a.server.AI = &fakeModel{chat: func(_ context.Context, c ai.Conversation, emit func(ai.Event)) error {
		asked = c
		emit(ai.Event{Text: "At Harbour Hall."})
		return nil
	}}

	// No one needs to be signed in.
	status, body := a.send("POST", "/public/events/"+e.slug+"/questions?language=de", "", question(" Where is it? "))
	if want := "event: text\ndata: {\"text\":\"At Harbour Hall.\"}\n\nevent: done\ndata: {}\n\n"; status != 200 || string(body) != want {
		t.Fatalf("%d %q", status, body)
	}
	if len(asked.Turns) != 1 || asked.Turns[0].Text != "Where is it?" || len(asked.Tools) != 0 {
		t.Fatalf("asked %+v with %d tools", asked.Turns, len(asked.Tools))
	}
	if !strings.Contains(asked.System, `"Night Owl Concerts"`) || strings.Contains(asked.System, "%!") {
		t.Fatalf("instructions = %s", asked.System)
	}
	raw := asked.System[strings.LastIndex(asked.System, "\n")+1:]
	var event struct {
		Name, Description, Starts string
		Venue                     map[string]string
		Types                     []map[string]any `json:"ticket_types"`
	}
	if err := json.Unmarshal([]byte(raw), &event); err != nil {
		t.Fatal(err)
	}
	if event.Name != "Sommerjazz" || event.Description != "Drei Bands." || event.Venue["address"] != "Kai 1" || !strings.Contains(event.Starts, " CE") {
		t.Fatalf("event = %s", raw)
	}
	types := map[any]map[string]any{}
	for _, t := range event.Types {
		types[t["name"]] = t
	}
	if got := types["Standing"]; got["price"] != "25.00 EUR" || got["sales"] != "on sale" || got["most_per_person"] != 6.0 {
		t.Fatalf("standing = %v", got)
	}
	if got := types["Guest list"]; got["price"] != "free" || got["sales"] != "sold out" {
		t.Fatalf("guest list = %v", got)
	}
	// What the page doesn't show stays out: how many there are, and that there is a promo code.
	if strings.Contains(raw, "1234") || strings.Contains(raw, "EARLY") {
		t.Fatalf("too much in %s", raw)
	}
}

func TestAskAboutEventChecks(t *testing.T) {
	a := newTestAPI(t)
	e := a.publishedEvent(freeTicket)
	path := "/public/events/" + e.slug + "/questions"
	if body := a.expect("POST", path, "", question("Where?"), 503); errorCode(body) != "ai_off" {
		t.Fatalf("body = %v", body)
	}
	answered := 0
	a.server.AI = &fakeModel{chat: func(context.Context, ai.Conversation, func(ai.Event)) error { answered++; return nil }}
	a.expect("POST", "/public/events/no-such-event/questions", "", question("Where?"), 404)
	if body := a.expect("POST", path, "", question(strings.Repeat("ü", 501)), 422); field(body, "text") != "too_long" {
		t.Errorf("body = %v", body)
	}
	draft := a.expect("GET", e.base+"/events/"+e.id, e.owner, nil, 200)
	draft["name"] = "Not out yet"
	slug := a.expect("POST", e.base+"/events", e.owner, draft, 201)["slug"].(string)
	a.expect("POST", "/public/events/"+slug+"/questions", "", question("Where?"), 404)
	if answered != 0 {
		t.Fatalf("the model was asked %d times", answered)
	}
}

func TestVisitorsQuestionsAreLimited(t *testing.T) {
	a := newTestAPI(t)
	e := a.publishedEvent(freeTicket)
	a.server.AI = &fakeModel{chat: func(context.Context, ai.Conversation, func(ai.Event)) error { return nil }}
	path := "/public/events/" + e.slug + "/questions"
	ask := func(visitor string) int {
		body, _ := json.Marshal(question("Where?"))
		r, w := httptest.NewRequest("POST", path, bytes.NewReader(body)), httptest.NewRecorder()
		r.RemoteAddr = visitor + ":5000"
		a.handler.ServeHTTP(w, r)
		return w.Code
	}
	for i, want := range []int{200, 200, 200, 429, 429, 429} { // 3 an hour for each visitor
		if got := ask("198.51.100.1"); got != want {
			t.Fatalf("question %d: %d", i+1, got)
		}
	}
	for i, want := range []int{200, 200, 429} { // 5 an hour for the event, of which 3 are used
		if got := ask("198.51.100.2"); got != want {
			t.Fatalf("another visitor's question %d: %d", i+1, got)
		}
	}
	// The organisation's own questions have their own limit.
	if status, _ := a.send("POST", e.base+"/questions", e.owner, question("How many?")); status != 200 {
		t.Fatalf("the organiser's question: %d", status)
	}
}
