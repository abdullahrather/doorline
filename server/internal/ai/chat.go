package ai

import (
	"context"
	"encoding/json"
	"log/slog"
	"maps"
	"slices"
	"time"
)

// Chatter answers in a conversation, looking things up with tools as it needs them.
type Chatter interface {
	// Chat streams the answer to the conversation's last turn: emit is called with each piece as
	// it is written and each time a tool is used, from one goroutine at a time.
	Chat(ctx context.Context, c Conversation, emit func(Event)) error
}

// Model is a model that can do both.
type Model interface {
	Asker
	Chatter
}

// Conversation is what a model answers in.
type Conversation struct {
	// Name names the use in the log, such as "sales_question".
	Name   string
	System string
	// Turns alternate, starting and ending with the person's.
	Turns []Turn
	Tools []Tool
}

// Turn is one message: the model's own earlier one, or the person's.
type Turn struct {
	Model bool
	Text  string
}

// Tool lets the model look something up. Several can run at once.
type Tool struct {
	Name, Description string
	// Properties are the input's, in JSON schema; all are required and strings.
	Properties map[string]any
	// Run answers with text, usually JSON. An error is logged, and the model only told that the
	// lookup failed; what the model did wrong, such as an unknown ID, belongs in the text.
	Run func(ctx context.Context, input json.RawMessage) (string, error)
}

// Event is a piece of the answer, or the name of a tool the model has started to use.
type Event struct {
	Text string
	Tool string
}

const (
	// maxRounds caps the requests for one answer, each but the last asking for tools.
	maxRounds = 8
	// chatTimeout covers one answer, tools included.
	chatTimeout = 4 * time.Minute
)

func (t Tool) required() []string {
	return slices.Sorted(maps.Keys(t.Properties)) // in the same order each time, for the prompt cache
}

func (t Tool) run(ctx context.Context, log *slog.Logger, input json.RawMessage) string {
	if len(input) == 0 {
		input = json.RawMessage("{}") // some servers send nothing for a tool without properties
	}
	result, err := t.Run(ctx, input)
	if err != nil {
		log.Error("ai tool failed", "tool", t.Name, "err", err)
		return "This lookup failed. Say that the figures can't be read right now."
	}
	return result
}

// writer passes text on, with an empty line between what was written before and after using a tool.
type writer struct {
	emit             func(Event)
	written, pending bool
}

func (w *writer) text(s string) {
	if s == "" {
		return
	}
	if w.pending && w.written {
		s = "\n\n" + s
	}
	w.written, w.pending = true, false
	w.emit(Event{Text: s})
}

func (w *writer) tool(name string) {
	w.pending = true
	w.emit(Event{Tool: name})
}
