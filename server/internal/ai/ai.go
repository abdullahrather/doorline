// Package ai asks a language model for answers in a fixed JSON shape: Claude, or any server
// with an OpenAI-compatible API, such as Ollama on the same machine.
package ai

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"time"
)

// Asker asks a model a question and decodes its answer into out.
type Asker interface {
	Ask(ctx context.Context, q Question, out any) error
}

// Question is one request to a model.
type Question struct {
	// System holds the instructions, User the material to work on.
	System, User string
	// Name names the answer's shape, such as "event_draft"; Schema is its JSON schema. Every
	// object in it lists all its properties as required and allows no others.
	Name   string
	Schema map[string]any
}

var (
	// ErrRefused: the model declined to answer.
	ErrRefused = errors.New("ai: the model declined to answer")
	// ErrUnavailable: the model couldn't be reached, is busy or rejected the request.
	ErrUnavailable = errors.New("ai: the model is unavailable")
	// ErrBadAnswer: the answer was cut off or isn't in the shape asked for.
	ErrBadAnswer = errors.New("ai: the answer is unusable")
)

const (
	// maxTokens leaves room for the model's thinking as well as the answer.
	maxTokens = 16000
	// timeout covers one question, retries included.
	timeout = 2 * time.Minute
)

func decode(answer string, out any) error {
	if err := json.Unmarshal([]byte(answer), out); err != nil {
		return fmt.Errorf("%w: %w", ErrBadAnswer, err)
	}
	return nil
}
