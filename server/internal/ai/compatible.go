package ai

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"strings"
)

// Compatible asks a server with an OpenAI-compatible API, such as Ollama.
type Compatible struct {
	// BaseURL includes the version, such as "http://localhost:11434/v1".
	BaseURL string
	Model   string
	// Key is sent as a bearer token; empty for servers that need none.
	Key string
	// ReasoningEffort is sent when set: "none" makes local reasoning models answer in seconds.
	ReasoningEffort string
	Log             *slog.Logger
}

type chatMessage struct {
	Role       string     `json:"role"`
	Content    string     `json:"content"`
	ToolCalls  []chatCall `json:"tool_calls,omitempty"`
	ToolCallID string     `json:"tool_call_id,omitempty"`
}

type chatCall struct {
	ID       string `json:"id"`
	Type     string `json:"type"`
	Function struct {
		Name      string `json:"name"`
		Arguments string `json:"arguments"`
	} `json:"function"`
}

type chatRequest struct {
	Model           string           `json:"model"`
	Messages        []chatMessage    `json:"messages"`
	MaxTokens       int              `json:"max_tokens"`
	ReasoningEffort string           `json:"reasoning_effort,omitempty"`
	ResponseFormat  map[string]any   `json:"response_format,omitempty"`
	Tools           []map[string]any `json:"tools,omitempty"`
	Stream          bool             `json:"stream,omitempty"`
	StreamOptions   map[string]any   `json:"stream_options,omitempty"`
}

type chatResponse struct {
	Model   string `json:"model"`
	Choices []struct {
		FinishReason string `json:"finish_reason"`
		Message      struct {
			Content string `json:"content"`
			Refusal string `json:"refusal"`
		} `json:"message"`
	} `json:"choices"`
	Usage struct {
		PromptTokens     int64 `json:"prompt_tokens"`
		CompletionTokens int64 `json:"completion_tokens"`
	} `json:"usage"`
}

// maxAnswerSize caps what is read from the model's server.
const maxAnswerSize = 1 << 20

// Ask implements Asker.
func (c *Compatible) Ask(ctx context.Context, q Question, out any) error {
	ctx, cancel := context.WithTimeout(ctx, timeout)
	defer cancel()
	res, err := c.post(ctx, chatRequest{
		Messages: []chatMessage{{Role: "system", Content: q.System}, {Role: "user", Content: q.User}},
		ResponseFormat: map[string]any{
			"type":        "json_schema",
			"json_schema": map[string]any{"name": q.Name, "strict": true, "schema": q.Schema},
		},
	})
	if err != nil {
		return err
	}
	defer func() { _ = res.Body.Close() }()
	raw, err := io.ReadAll(io.LimitReader(res.Body, maxAnswerSize))
	if err != nil {
		return fmt.Errorf("%w: %w", ErrUnavailable, err)
	}
	var answer chatResponse
	if err := decode(string(raw), &answer); err != nil {
		return err
	}
	if len(answer.Choices) == 0 {
		return fmt.Errorf("%w: no choices", ErrBadAnswer)
	}
	choice := answer.Choices[0]
	c.Log.Info("ai answer", "question", q.Name, "model", answer.Model, "stop_reason", choice.FinishReason,
		"input_tokens", answer.Usage.PromptTokens, "output_tokens", answer.Usage.CompletionTokens)
	if choice.Message.Refusal != "" || choice.FinishReason == "content_filter" {
		return ErrRefused
	}
	if choice.FinishReason != "stop" {
		return fmt.Errorf("%w: stopped by %q", ErrBadAnswer, choice.FinishReason)
	}
	return decode(choice.Message.Content, out)
}

// post sends a request and returns the answer once it has started with status 200. The caller
// closes its body.
func (c *Compatible) post(ctx context.Context, request chatRequest) (*http.Response, error) {
	request.Model, request.MaxTokens, request.ReasoningEffort = c.Model, maxTokens, c.ReasoningEffort
	body, err := json.Marshal(request)
	if err != nil {
		return nil, err
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, strings.TrimRight(c.BaseURL, "/")+"/chat/completions", bytes.NewReader(body))
	if err != nil {
		return nil, err
	}
	req.Header.Set("Content-Type", "application/json")
	if c.Key != "" {
		req.Header.Set("Authorization", "Bearer "+c.Key)
	}
	res, err := http.DefaultClient.Do(req)
	if err != nil {
		return nil, fmt.Errorf("%w: %w", ErrUnavailable, err)
	}
	if res.StatusCode != http.StatusOK {
		defer func() { _ = res.Body.Close() }()
		raw, _ := io.ReadAll(io.LimitReader(res.Body, 300))
		return nil, fmt.Errorf("%w: status %d: %s", ErrUnavailable, res.StatusCode, raw)
	}
	return res, nil
}
