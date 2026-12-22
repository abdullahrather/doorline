package httpapi

import (
	"context"
	"encoding/json"
	"reflect"
	"strings"
	"testing"

	"github.com/abdullahrather/doorline/server/internal/ai"
)

// fakeModel answers every question with answer, or fails with err.
type fakeModel struct {
	answer string
	err    error
	asked  []ai.Question
	// chat answers in a conversation.
	chat func(ctx context.Context, c ai.Conversation, emit func(ai.Event)) error
}

func (f *fakeModel) Chat(ctx context.Context, c ai.Conversation, emit func(ai.Event)) error {
	return f.chat(ctx, c, emit)
}

func (f *fakeModel) Ask(_ context.Context, q ai.Question, out any) error {
	f.asked = append(f.asked, q)
	if f.err != nil {
		return f.err
	}
	return json.Unmarshal([]byte(f.answer), out)
}

const goodDraft = `{"name":" Harbour Lights ","description":"Three bands by the water.\n\nBring a jacket.","missing":["When do doors open?"," "]}`

func TestDraftEvent(t *testing.T) {
	a := newTestAPI(t)
	model := &fakeModel{answer: goodDraft}
	a.server.AI = model
	owner := a.signUpVerified("mira@example.com", "correct horse battery")
	path := "/organisations/" + a.createOrganisation(owner, "Harbour Hall") + "/event-drafts"

	draft := a.expect("POST", path, owner, map[string]any{"notes": " 3 bands, harbour, cold ", "language": "de"}, 200)
	want := map[string]any{"name": "Harbour Lights", "description": "Three bands by the water.\n\nBring a jacket.", "missing": []any{"When do doors open?"}}
	if !reflect.DeepEqual(draft, want) {
		t.Fatalf("draft = %v", draft)
	}
	q := model.asked[0]
	if q.User != "<notes>\n3 bands, harbour, cold\n</notes>" || !strings.Contains(q.System, "in German") {
		t.Fatalf("question = %+v", q)
	}
	var events int
	if err := a.pool.QueryRow(context.Background(), "SELECT count(*) FROM events").Scan(&events); err != nil || events != 0 {
		t.Fatalf("%d events saved, %v", events, err)
	}
}

func TestFeaturesSayWhetherAIIsSetUp(t *testing.T) {
	a := newTestAPI(t)
	if features := a.expect("GET", "/features", "", nil, 200); features["ai"] != false {
		t.Fatalf("without a model: %v", features)
	}
	a.server.AI = &fakeModel{}
	if features := a.expect("GET", "/features", "", nil, 200); features["ai"] != true {
		t.Fatalf("with a model: %v", features)
	}
}

func TestDraftEventIsForOwnersAndManagers(t *testing.T) {
	a := newTestAPI(t)
	a.server.AI = &fakeModel{answer: goodDraft}
	owner := a.signUpVerified("mira@example.com", "correct horse battery")
	org := a.createOrganisation(owner, "Harbour Hall")
	path, body := "/organisations/"+org+"/event-drafts", map[string]any{"notes": "3 bands", "language": "en"}

	manager := a.signUpVerified("noor@example.com", "correct horse battery")
	a.join(owner, org, "noor@example.com", manager, "manager")
	scanner := a.signUpVerified("sam@example.com", "correct horse battery")
	a.join(owner, org, "sam@example.com", scanner, "door_staff")
	stranger := a.signUpVerified("lee@example.com", "correct horse battery")

	a.expect("POST", path, manager, body, 200)
	a.expect("POST", path, scanner, body, 403)
	a.expect("POST", path, stranger, body, 404)
	a.expect("POST", path, "", body, 401)
}

func TestDraftEventChecksTheNotes(t *testing.T) {
	a := newTestAPI(t)
	model := &fakeModel{answer: goodDraft}
	a.server.AI = model
	owner := a.signUpVerified("mira@example.com", "correct horse battery")
	path := "/organisations/" + a.createOrganisation(owner, "Harbour Hall") + "/event-drafts"

	for _, tt := range []struct{ notes, language, field, code string }{
		{"  ", "en", "notes", "required"},
		{strings.Repeat("ü", 5001), "en", "notes", "too_long"},
		{"3 bands", "fr", "language", "invalid"},
	} {
		body := a.expect("POST", path, owner, map[string]any{"notes": tt.notes, "language": tt.language}, 422)
		if field(body, tt.field) != tt.code {
			t.Errorf("%s: %v", tt.code, body)
		}
	}
	if len(model.asked) != 0 {
		t.Fatal("the model was asked about invalid notes")
	}
	// Invalid notes don't count towards the limit of 3 an hour.
	for range 3 {
		a.expect("POST", path, owner, map[string]any{"notes": strings.Repeat("ü", 5000), "language": "en"}, 200)
	}
	a.expect("POST", path, owner, map[string]any{"notes": "3 bands", "language": "en"}, 429)
	other := "/organisations/" + a.createOrganisation(owner, "Second Hall") + "/event-drafts"
	a.expect("POST", other, owner, map[string]any{"notes": "3 bands", "language": "en"}, 200)
}

func TestDraftEventWithoutAnAnswer(t *testing.T) {
	long := func(name, description int) string {
		raw, _ := json.Marshal(map[string]any{"name": strings.Repeat("n", name), "description": strings.Repeat("d", description), "missing": []string{}})
		return string(raw)
	}
	tests := []struct {
		name   string
		model  ai.Model
		status int
		code   string
	}{
		{"off", nil, 503, "ai_off"},
		{"unavailable", &fakeModel{err: ai.ErrUnavailable}, 503, "ai_unavailable"},
		{"refused", &fakeModel{err: ai.ErrRefused}, 422, "invalid"},
		{"no name", &fakeModel{answer: long(0, 10)}, 503, "ai_unavailable"},
		{"name too long", &fakeModel{answer: long(151, 10)}, 503, "ai_unavailable"},
		{"name on two lines", &fakeModel{answer: `{"name":"a\nb","description":"c","missing":[]}`}, 503, "ai_unavailable"},
		{"no description", &fakeModel{answer: long(10, 0)}, 503, "ai_unavailable"},
		{"description too long", &fakeModel{answer: long(10, 10_001)}, 503, "ai_unavailable"},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			a := newTestAPI(t)
			a.server.AI = tt.model
			owner := a.signUpVerified("mira@example.com", "correct horse battery")
			path := "/organisations/" + a.createOrganisation(owner, "Harbour Hall") + "/event-drafts"
			body := a.expect("POST", path, owner, map[string]any{"notes": "3 bands", "language": "en"}, tt.status)
			if errorCode(body) != tt.code {
				t.Fatalf("body = %v", body)
			}
			if tt.name == "refused" && field(body, "notes") != "refused" {
				t.Fatalf("body = %v", body)
			}
		})
	}
}
