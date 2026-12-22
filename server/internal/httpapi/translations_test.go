package httpapi

import (
	"encoding/json"
	"reflect"
	"strings"
	"testing"

	"github.com/abdullahrather/doorline/server/internal/ai"
)

var freeTicket = map[string]any{"name": "Standing", "price_minor": 0, "quantity": 10, "max_per_order": 4}

// changeEvent saves the event with another name and description.
func (a *testAPI) changeEvent(e saleEvent, name, description string) {
	a.t.Helper()
	body := a.expect("GET", e.base+"/events/"+e.id, e.owner, nil, 200)
	body["name"], body["description"] = name, description
	a.expect("PUT", e.base+"/events/"+e.id, e.owner, body, 200)
}

func TestVisitorsSeeTheEventInTheirLanguage(t *testing.T) {
	a := newTestAPI(t)
	e := a.publishedEvent(freeTicket)
	a.changeEvent(e, "Summer Jazz", "Three bands.")
	path := e.base + "/events/" + e.id + "/translations"
	if got := a.list(path, e.owner); len(got) != 0 {
		t.Fatalf("versions = %v", got)
	}
	saved := a.expect("PUT", path+"/de", e.owner, map[string]any{"name": " Sommerjazz ", "description": "Drei Bands."}, 200)
	want := map[string]any{"language": "de", "name": "Sommerjazz", "description": "Drei Bands.", "outdated": false}
	if !reflect.DeepEqual(saved, want) {
		t.Fatalf("saved = %v", saved)
	}

	for query, text := range map[string][2]string{
		"":             {"Summer Jazz", "Three bands."},
		"?language=en": {"Summer Jazz", "Three bands."},
		"?language=de": {"Sommerjazz", "Drei Bands."},
	} {
		event := a.expect("GET", "/public/events/"+e.slug+query, "", nil, 200)
		if event["name"] != text[0] || event["description"] != text[1] {
			t.Errorf("event%s = %v, %v", query, event["name"], event["description"])
		}
		if listed := a.list("/public/events"+query, ""); len(listed) != 1 || listed[0]["name"] != text[0] {
			t.Errorf("list%s = %v", query, listed)
		}
	}

	// Without a description of its own, a version keeps the original's.
	a.expect("PUT", path+"/de", e.owner, map[string]any{"name": "Sommerjazz", "description": ""}, 200)
	if event := a.expect("GET", "/public/events/"+e.slug+"?language=de", "", nil, 200); event["name"] != "Sommerjazz" || event["description"] != "Three bands." {
		t.Errorf("event = %v, %v", event["name"], event["description"])
	}

	a.expect("DELETE", path+"/de", e.owner, nil, 204)
	a.expect("DELETE", path+"/de", e.owner, nil, 404)
	if event := a.expect("GET", "/public/events/"+e.slug+"?language=de", "", nil, 200); event["name"] != "Summer Jazz" {
		t.Errorf("after removing: %v", event["name"])
	}
}

func TestATranslationIsOutdatedOnceTheOriginalChanges(t *testing.T) {
	a := newTestAPI(t)
	e := a.publishedEvent(freeTicket)
	path := e.base + "/events/" + e.id + "/translations"
	outdated := func() any { return a.list(path, e.owner)[0]["outdated"] }
	german := map[string]any{"name": "Sommerjazz", "description": ""}

	a.expect("PUT", path+"/de", e.owner, german, 200)
	a.changeEvent(e, "Summer Jazz", "")
	if outdated() != false {
		t.Error("outdated though the text is the same")
	}
	a.changeEvent(e, "Summer Jazz", "Now with food.")
	if outdated() != true {
		t.Error("not outdated after the description changed")
	}
	a.expect("PUT", path+"/de", e.owner, german, 200)
	if outdated() != false {
		t.Error("still outdated after saving")
	}
}

func TestTranslationsAreForOwnersAndManagers(t *testing.T) {
	a := newTestAPI(t)
	a.server.AI = &fakeModel{answer: `{"name":"Sommerjazz","description":""}`}
	e := a.publishedEvent(freeTicket)
	path, text := e.base+"/events/"+e.id+"/translations", map[string]any{"name": "Sommerjazz", "description": ""}
	a.expect("PUT", path+"/de", e.owner, text, 200)
	door := a.signUpVerified("door@example.com", "door password")
	a.join(e.owner, strings.TrimPrefix(e.base, "/organisations/"), "door@example.com", door, "door_staff")
	stranger := a.signUpVerified("lee@example.com", "stranger password")
	other := "/organisations/" + a.createOrganisation(stranger, "Other Nights") + "/events/" + e.id + "/translations"

	a.expect("GET", path, door, nil, 200)
	for _, call := range []struct {
		method, path string
		body         any
	}{{"PUT", "/de", text}, {"DELETE", "/de", nil}, {"POST", "/de/draft", nil}} {
		a.expect(call.method, path+call.path, door, call.body, 403)
		a.expect(call.method, path+call.path, stranger, call.body, 404)
		// Someone else's event can't be reached through one's own organisation.
		a.expect(call.method, other+call.path, stranger, call.body, 404)
	}
	a.expect("GET", path, stranger, nil, 404)
	a.expect("GET", other, stranger, nil, 404)
	if got := a.list(path, e.owner); len(got) != 1 || got[0]["name"] != "Sommerjazz" {
		t.Fatalf("versions = %v", got)
	}
}

func TestTranslationChecks(t *testing.T) {
	a := newTestAPI(t)
	e := a.publishedEvent(freeTicket)
	path := e.base + "/events/" + e.id + "/translations"
	for _, tt := range []struct{ language, name, description, field, code string }{
		{"de", " ", "", "name", "required"},
		{"de", strings.Repeat("ü", 151), "", "name", "too_long"},
		{"de", "a\nb", "", "name", "invalid"},
		{"de", "Jazz", strings.Repeat("ü", 10_001), "description", "too_long"},
		{"fr", "Jazz", "", "language", "invalid"},
	} {
		body := a.expect("PUT", path+"/"+tt.language, e.owner, map[string]any{"name": tt.name, "description": tt.description}, 422)
		if field(body, tt.field) != tt.code {
			t.Errorf("%s: %v", tt.code, body)
		}
	}
}

func TestDraftEventTranslation(t *testing.T) {
	a := newTestAPI(t)
	e := a.publishedEvent(freeTicket)
	a.changeEvent(e, "Summer Jazz", "Three bands.")
	path := e.base + "/events/" + e.id + "/translations"
	if body := a.expect("POST", path+"/de/draft", e.owner, nil, 503); errorCode(body) != "ai_off" {
		t.Fatalf("body = %v", body)
	}

	model := &fakeModel{answer: `{"name":"Sommerjazz","description":"Drei Bands."}`}
	a.server.AI = model
	draft := a.expect("POST", path+"/de/draft", e.owner, nil, 200)
	if want := map[string]any{"name": "Sommerjazz", "description": "Drei Bands."}; !reflect.DeepEqual(draft, want) {
		t.Fatalf("draft = %v", draft)
	}
	var asked map[string]string
	if err := json.Unmarshal([]byte(model.asked[0].User), &asked); err != nil || asked["name"] != "Summer Jazz" || asked["description"] != "Three bands." {
		t.Fatalf("asked about %v, %v", asked, err)
	}
	if !strings.Contains(model.asked[0].System, "into German") || strings.Contains(model.asked[0].System, "%!") {
		t.Fatalf("instructions = %s", model.asked[0].System)
	}
	if got := a.list(path, e.owner); len(got) != 0 {
		t.Fatalf("the draft was saved: %v", got)
	}

	a.expect("POST", path+"/fr/draft", e.owner, nil, 422)
	a.server.AI = &fakeModel{err: ai.ErrRefused}
	if body := a.expect("POST", path+"/de/draft", e.owner, nil, 422); field(body, "description") != "refused" {
		t.Fatalf("body = %v", body)
	}
	a.server.AI = &fakeModel{answer: `{"name":"Sommerjazz","description":""}`}
	if body := a.expect("POST", path+"/de/draft", e.owner, nil, 503); errorCode(body) != "ai_unavailable" {
		t.Fatalf("a translation without the description was accepted: %v", body)
	}
	a.expect("POST", path+"/de/draft", e.owner, nil, 429) // the 4th question in the hour
}
