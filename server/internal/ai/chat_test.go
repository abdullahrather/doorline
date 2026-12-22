package ai

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"reflect"
	"strings"
	"testing"
)

// streamingModel answers each request with the next script, and records the requests.
func streamingModel(t *testing.T, scripts ...string) (string, *[]map[string]any) {
	t.Helper()
	var got []map[string]any
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var body map[string]any
		_ = json.NewDecoder(r.Body).Decode(&body)
		got = append(got, body)
		w.Header().Set("Content-Type", "text/event-stream")
		_, _ = io.WriteString(w, scripts[min(len(got), len(scripts))-1])
	}))
	t.Cleanup(server.Close)
	return server.URL, &got
}

func sse(events ...string) string {
	var out strings.Builder
	for _, e := range events {
		var typed struct{ Type string }
		_ = json.Unmarshal([]byte(e), &typed)
		if typed.Type != "" {
			fmt.Fprintf(&out, "event: %s\n", typed.Type)
		}
		fmt.Fprintf(&out, "data: %s\n\n", e)
	}
	return out.String()
}

func claudeStream(stop string, blocks ...string) string {
	events := []string{`{"type":"message_start","message":{"id":"msg_1","type":"message","role":"assistant","model":"claude-opus-5-5","content":[],"stop_reason":null,"usage":{"input_tokens":10,"output_tokens":1}}}`}
	for i, b := range blocks {
		start, delta, _ := strings.Cut(b, "|")
		events = append(events,
			fmt.Sprintf(`{"type":"content_block_start","index":%d,"content_block":%s}`, i, start),
			fmt.Sprintf(`{"type":"content_block_delta","index":%d,"delta":%s}`, i, delta),
			fmt.Sprintf(`{"type":"content_block_stop","index":%d}`, i))
	}
	return sse(append(events, `{"type":"message_delta","delta":{"stop_reason":"`+stop+`"},"usage":{"output_tokens":5}}`, `{"type":"message_stop"}`)...)
}

func claudeText(s string) string {
	return `{"type":"text","text":""}|{"type":"text_delta","text":"` + s + `"}`
}

const claudeLookup = `{"type":"tool_use","id":"toolu_1","name":"look_up","input":{}}|{"type":"input_json_delta","partial_json":"{\"id\":\"7\"}"}`

func compatibleStream(finish string, deltas ...string) string {
	var events []string
	for _, d := range deltas {
		events = append(events, `{"model":"local","choices":[{"index":0,"delta":`+d+`,"finish_reason":null}]}`)
	}
	return sse(append(events, `{"model":"local","choices":[{"index":0,"delta":{},"finish_reason":"`+finish+`"}]}`,
		`{"model":"local","choices":[],"usage":{"prompt_tokens":10,"completion_tokens":5}}`, "[DONE]")...)
}

var providers = map[string]struct {
	model func(url string) Model
	// lookup asks for the tool with some text first, answer writes text; the rest end badly.
	lookup, answer, refused, cut string
}{
	"claude": {
		func(url string) Model { return NewClaude("key", DefaultClaudeModel, url, quiet) },
		claudeStream("tool_use", claudeText("One moment."), claudeLookup), claudeStream("end_turn", claudeText("It is "), claudeText("blue.")),
		claudeStream("refusal"), claudeStream("max_tokens", claudeText("It is")),
	},
	"compatible": {
		func(url string) Model { return &Compatible{BaseURL: url, Model: "local", Log: quiet} },
		compatibleStream("tool_calls", `{"content":"One moment."}`,
			`{"tool_calls":[{"index":0,"id":"call_1","type":"function","function":{"name":"look_up","arguments":"{\"id\":"}}]}`,
			`{"tool_calls":[{"index":0,"function":{"arguments":"\"7\"}"}}]}`),
		compatibleStream("stop", `{"content":"It is "}`, `{"content":"blue."}`),
		compatibleStream("content_filter"), compatibleStream("length", `{"content":"It is"}`),
	},
}

func conversation(run func(context.Context, json.RawMessage) (string, error)) Conversation {
	return Conversation{
		Name: "test", System: "Answer.", Turns: []Turn{{Text: "Hi"}, {Model: true, Text: "Hello"}, {Text: "Which colour is 7?"}},
		Tools: []Tool{{Name: "look_up", Description: "Looks up.", Properties: map[string]any{"id": map[string]any{"type": "string"}}, Run: run}},
	}
}

func TestChatLooksUpAndStreams(t *testing.T) {
	for name, p := range providers {
		t.Run(name, func(t *testing.T) {
			url, got := streamingModel(t, p.lookup, p.answer)
			var input string
			var events []Event
			err := p.model(url).Chat(context.Background(), conversation(func(_ context.Context, in json.RawMessage) (string, error) {
				input = string(in)
				return "blue-result", nil
			}), func(e Event) { events = append(events, e) })
			if err != nil {
				t.Fatal(err)
			}
			want := []Event{{Text: "One moment."}, {Tool: "look_up"}, {Text: "\n\nIt is "}, {Text: "blue."}}
			if !reflect.DeepEqual(events, want) {
				t.Errorf("events = %+v", events)
			}
			if input != `{"id":"7"}` {
				t.Errorf("tool input = %s", input)
			}
			if len(*got) != 2 {
				t.Fatalf("%d requests", len(*got))
			}
			first, _ := json.Marshal((*got)[0])
			second, _ := json.Marshal((*got)[1])
			for _, part := range []string{"Which colour is 7?", "Hello", `"look_up"`, `"required":["id"]`, `"stream":true`} {
				if !strings.Contains(string(first), part) {
					t.Errorf("the first request lacks %s: %s", part, first)
				}
			}
			if !strings.Contains(string(second), "blue-result") || !strings.Contains(string(second), "Which colour is 7?") {
				t.Errorf("the second request lacks the result or the question: %s", second)
			}
			if _, kept := (*got)[0]["thread"]; kept {
				t.Error("the API was asked to keep the conversation")
			}
		})
	}
}

func TestChatFailures(t *testing.T) {
	for name, p := range providers {
		for _, tt := range []struct {
			name, script string
			want         error
		}{
			{"refused", p.refused, ErrRefused},
			{"cut off", p.cut, ErrBadAnswer},
			{"never done with tools", p.lookup, ErrBadAnswer},
		} {
			t.Run(name+" "+tt.name, func(t *testing.T) {
				url, got := streamingModel(t, tt.script)
				err := p.model(url).Chat(context.Background(), conversation(func(context.Context, json.RawMessage) (string, error) { return "blue", nil }), func(Event) {})
				if !errors.Is(err, tt.want) {
					t.Fatalf("Chat = %v, want %v", err, tt.want)
				}
				if len(*got) > maxRounds {
					t.Fatalf("%d requests", len(*got))
				}
			})
		}
		t.Run(name+" can't be reached", func(t *testing.T) {
			if err := p.model("http://127.0.0.1:1").Chat(context.Background(), conversation(nil), func(Event) {}); !errors.Is(err, ErrUnavailable) {
				t.Fatalf("Chat = %v", err)
			}
		})
		t.Run(name+" isn't told why a lookup failed", func(t *testing.T) {
			url, got := streamingModel(t, p.lookup, p.answer)
			err := p.model(url).Chat(context.Background(), conversation(func(context.Context, json.RawMessage) (string, error) {
				return "", errors.New("password of the database")
			}), func(Event) {})
			second, _ := json.Marshal((*got)[1])
			if err != nil || strings.Contains(string(second), "password") || !strings.Contains(string(second), "This lookup failed") {
				t.Fatalf("%v, %s", err, second)
			}
		})
	}
}

func TestCompatibleRunsSeveralToolCalls(t *testing.T) {
	// Some servers, such as Ollama, send whole calls, all with index 0.
	url, got := streamingModel(t, compatibleStream("tool_calls",
		`{"tool_calls":[{"index":0,"id":"a","function":{"name":"look_up","arguments":"{\"id\":\"1\"}"}}]}`,
		`{"tool_calls":[{"index":0,"id":"b","function":{"name":"look_up","arguments":"{\"id\":\"2\"}"}},{"index":0,"id":"c","function":{"name":"made_up","arguments":"{}"}}]}`,
	), providers["compatible"].answer)
	err := (&Compatible{BaseURL: url, Model: "local", Log: quiet}).Chat(context.Background(), conversation(func(_ context.Context, in json.RawMessage) (string, error) {
		return "for " + string(in), nil
	}), func(Event) {})
	if err != nil {
		t.Fatal(err)
	}
	messages := (*got)[1]["messages"].([]any)
	var results []string
	for _, m := range messages[len(messages)-3:] {
		m := m.(map[string]any)
		results = append(results, fmt.Sprint(m["role"], " ", m["tool_call_id"], " ", m["content"]))
	}
	want := []string{`tool a for {"id":"1"}`, `tool b for {"id":"2"}`, `tool c There is no such tool.`}
	if !reflect.DeepEqual(results, want) {
		t.Fatalf("results = %q", results)
	}
}

func TestCompatibleStreamBrokenOff(t *testing.T) {
	url, _ := streamingModel(t, sse(`{"choices":[{"delta":{"content":"It is"},"finish_reason":null}]}`))
	err := (&Compatible{BaseURL: url, Model: "local", Log: quiet}).Chat(context.Background(), conversation(nil), func(Event) {})
	if !errors.Is(err, ErrBadAnswer) {
		t.Fatalf("Chat = %v", err)
	}
}
