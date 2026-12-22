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
	Role    string `json:"role"`
	Content string `json:"content"`
}

type chatRequest struct {
	Model           string         `json:"model"`
	Messages        []chatMessage  `json:"messages"`
	MaxTokens       int            `json:"max_tokens"`
	ReasoningEffort string         `json:"reasoning_effort,omitempty"`
	ResponseFormat  map[string]any `json:"response_format"`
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
	body, err := json.Marshal(chatRequest{
		Model:           c.Model,
		Messages:        []chatMessage{{"system", q.System}, {"user", q.User}},
		MaxTokens:       maxTokens,
		ReasoningEffort: c.ReasoningEffort,
		ResponseFormat: map[string]any{
			"type":        "json_schema",
			"json_schema": map[string]any{"name": q.Name, "strict": true, "schema": q.Schema},
		},
	})
	if err != nil {
		return err
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, strings.TrimRight(c.BaseURL, "/")+"/chat/completions", bytes.NewReader(body))
	if err != nil {
		return err
	}
	req.Header.Set("Content-Type", "application/json")
	if c.Key != "" {
		req.Header.Set("Authorization", "Bearer "+c.Key)
	}
	res, err := http.DefaultClient.Do(req)
	if err != nil {
		return fmt.Errorf("%w: %w", ErrUnavailable, err)
	}
	defer func() { _ = res.Body.Close() }()
	raw, err := io.ReadAll(io.LimitReader(res.Body, maxAnswerSize))
	if err != nil {
		return fmt.Errorf("%w: %w", ErrUnavailable, err)
	}
	if res.StatusCode != http.StatusOK {
		return fmt.Errorf("%w: status %d: %.300s", ErrUnavailable, res.StatusCode, raw)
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
