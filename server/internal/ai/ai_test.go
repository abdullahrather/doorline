package ai

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"reflect"
	"testing"
)

var quiet = slog.New(slog.NewTextHandler(io.Discard, nil))

var question = Question{
	System: "Answer.", User: "What?", Name: "reply",
	Schema: map[string]any{
		"type": "object", "additionalProperties": false, "required": []string{"text"},
		"properties": map[string]any{"text": map[string]any{"type": "string"}},
	},
}

type reply struct {
	Text string `json:"text"`
}

type recorded struct {
	path   string
	header http.Header
	body   map[string]any
}

// fakeModel answers every request with status and body, and records the last one.
func fakeModel(t *testing.T, status int, body string) (string, *recorded) {
	t.Helper()
	got := &recorded{}
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		got.path, got.header, got.body = r.URL.Path, r.Header, nil
		_ = json.NewDecoder(r.Body).Decode(&got.body)
		w.Header().Set("Content-Type", "application/json")
		w.Header().Set("Retry-After-Ms", "1") // the SDK's retries shouldn't slow the tests
		w.WriteHeader(status)
		_, _ = io.WriteString(w, body)
	}))
	t.Cleanup(server.Close)
	return server.URL, got
}

func claudeAnswer(stop, text string) string {
	content, _ := json.Marshal([]map[string]any{{"type": "thinking", "thinking": "", "signature": "x"}, {"type": "text", "text": text}})
	return `{"id":"msg_1","type":"message","role":"assistant","model":"claude-opus-5-5","stop_reason":"` + stop +
		`","content":` + string(content) + `,"usage":{"input_tokens":10,"output_tokens":5}}`
}

func compatibleAnswer(stop, text, refusal string) string {
	message, _ := json.Marshal(map[string]any{"role": "assistant", "content": text, "refusal": refusal})
	return `{"model":"local","choices":[{"finish_reason":"` + stop + `","message":` + string(message) + `}],"usage":{"prompt_tokens":10,"completion_tokens":5}}`
}

func TestClaudeRequest(t *testing.T) {
	t.Setenv("ANTHROPIC_AUTH_TOKEN", "someone-elses")
	url, got := fakeModel(t, 200, claudeAnswer("end_turn", `{"text":"hello"}`))
	var out reply
	if err := NewClaude("key-1", DefaultClaudeModel, url, quiet).Ask(context.Background(), question, &out); err != nil || out.Text != "hello" {
		t.Fatalf("Ask = %+v, %v", out, err)
	}
	if got.path != "/v1/messages" || got.header.Get("Authorization") != "Bearer key-1" {
		t.Fatalf("path %s, headers %v", got.path, got.header)
	}
	if got.header.Get("Anthropic-Beta") != "server-side-fallback-2026-07-01" || got.body["fallbacks"] != "default" {
		t.Errorf("no fallback: %v, %v", got.header.Get("Anthropic-Beta"), got.body["fallbacks"])
	}
	config := got.body["output_config"].(map[string]any)
	format := config["format"].(map[string]any)
	if got.body["model"] != "claude-opus-5-5" || config["effort"] != "medium" || format["type"] != "json_schema" ||
		!reflect.DeepEqual(format["schema"], asJSON(question.Schema)) {
		t.Errorf("body = %v", got.body)
	}
	// The model rejects these.
	for _, field := range []string{"thinking", "temperature", "tool_choice"} {
		if _, set := got.body[field]; set {
			t.Errorf("%s was sent", field)
		}
	}
}

func TestCompatibleRequest(t *testing.T) {
	url, got := fakeModel(t, 200, compatibleAnswer("stop", `{"text":"hello"}`, ""))
	c := &Compatible{BaseURL: url + "/v1/", Model: "local", Log: quiet}
	var out reply
	if err := c.Ask(context.Background(), question, &out); err != nil || out.Text != "hello" {
		t.Fatalf("Ask = %+v, %v", out, err)
	}
	if got.path != "/v1/chat/completions" || got.header.Get("Authorization") != "" || got.body["model"] != "local" {
		t.Fatalf("request = %+v", got)
	}
	if _, set := got.body["reasoning_effort"]; set {
		t.Error("reasoning_effort was sent without being set")
	}
	format := got.body["response_format"].(map[string]any)["json_schema"].(map[string]any)
	if format["name"] != "reply" || format["strict"] != true || !reflect.DeepEqual(format["schema"], asJSON(question.Schema)) {
		t.Errorf("format = %v", format)
	}

	c.Key, c.ReasoningEffort = "key-2", "none"
	if err := c.Ask(context.Background(), question, &out); err != nil {
		t.Fatal(err)
	}
	if got.header.Get("Authorization") != "Bearer key-2" || got.body["reasoning_effort"] != "none" {
		t.Errorf("request = %+v", got)
	}
}

func asJSON(v any) (out any) {
	raw, _ := json.Marshal(v)
	_ = json.Unmarshal(raw, &out)
	return out
}

func TestFailures(t *testing.T) {
	claude := func(url string) Asker { return NewClaude("key", DefaultClaudeModel, url, quiet) }
	compatible := func(url string) Asker { return &Compatible{BaseURL: url, Model: "local", Log: quiet} }
	tests := []struct {
		name   string
		asker  func(string) Asker
		status int
		body   string
		want   error
	}{
		{"claude refuses", claude, 200, claudeAnswer("refusal", ""), ErrRefused},
		{"claude is cut off", claude, 200, claudeAnswer("max_tokens", `{"text":"hel`), ErrBadAnswer},
		{"claude is cut off after valid JSON", claude, 200, claudeAnswer("max_tokens", `{"text":"hel"}`), ErrBadAnswer},
		{"claude answers no JSON", claude, 200, claudeAnswer("end_turn", "hello"), ErrBadAnswer},
		{"claude is overloaded", claude, 529, `{"type":"error","error":{"type":"overloaded_error","message":"Overloaded"}}`, ErrUnavailable},
		{"claude rejects the key", claude, 401, `{"type":"error","error":{"type":"authentication_error","message":"no"}}`, ErrUnavailable},
		{"compatible refuses", compatible, 200, compatibleAnswer("stop", "", "I can't."), ErrRefused},
		{"compatible filters", compatible, 200, compatibleAnswer("content_filter", "", ""), ErrRefused},
		{"compatible is cut off", compatible, 200, compatibleAnswer("length", `{"text":"hel"}`, ""), ErrBadAnswer},
		{"compatible answers no JSON", compatible, 200, compatibleAnswer("stop", "hello", ""), ErrBadAnswer},
		{"compatible has no choices", compatible, 200, `{"choices":[]}`, ErrBadAnswer},
		{"compatible lacks the model", compatible, 404, `{"error":{"message":"model not found"}}`, ErrUnavailable},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			url, _ := fakeModel(t, tt.status, tt.body)
			var out reply
			if err := tt.asker(url).Ask(context.Background(), question, &out); !errors.Is(err, tt.want) {
				t.Fatalf("Ask = %v, want %v", err, tt.want)
			}
		})
	}
	for name, asker := range map[string]func(string) Asker{"claude": claude, "compatible": compatible} {
		t.Run(name+" can't be reached", func(t *testing.T) {
			var out reply
			if err := asker("http://127.0.0.1:1").Ask(context.Background(), question, &out); !errors.Is(err, ErrUnavailable) {
				t.Fatalf("Ask = %v", err)
			}
		})
	}
}
