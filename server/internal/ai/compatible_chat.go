package ai

import (
	"bufio"
	"context"
	"encoding/json"
	"fmt"
	"strings"
	"sync"
)

type chatChunk struct {
	Model   string `json:"model"`
	Choices []struct {
		FinishReason string `json:"finish_reason"`
		Delta        struct {
			Content   string     `json:"content"`
			Refusal   string     `json:"refusal"`
			ToolCalls []chatCall `json:"tool_calls"`
		} `json:"delta"`
	} `json:"choices"`
	Usage struct {
		PromptTokens     int64 `json:"prompt_tokens"`
		CompletionTokens int64 `json:"completion_tokens"`
	} `json:"usage"`
}

// Chat implements Chatter.
func (c *Compatible) Chat(ctx context.Context, conversation Conversation, emit func(Event)) error {
	ctx, cancel := context.WithTimeout(ctx, chatTimeout)
	defer cancel()
	messages := []chatMessage{{Role: "system", Content: conversation.System}}
	for _, turn := range conversation.Turns {
		role := "user"
		if turn.Model {
			role = "assistant"
		}
		messages = append(messages, chatMessage{Role: role, Content: turn.Text})
	}
	tools, byName := []map[string]any{}, map[string]Tool{}
	for _, tool := range conversation.Tools {
		byName[tool.Name] = tool
		tools = append(tools, map[string]any{"type": "function", "function": map[string]any{
			"name": tool.Name, "description": tool.Description,
			"parameters": map[string]any{"type": "object", "properties": tool.Properties, "required": tool.required(), "additionalProperties": false},
		}})
	}
	out := writer{emit: emit}
	for range maxRounds {
		message, err := c.round(ctx, conversation.Name, chatRequest{Messages: messages, Tools: tools}, &out)
		if err != nil {
			return err
		}
		if len(message.ToolCalls) == 0 {
			if !out.written {
				return fmt.Errorf("%w: no text", ErrBadAnswer)
			}
			return nil
		}
		results := make([]chatMessage, len(message.ToolCalls))
		var running sync.WaitGroup
		for i, call := range message.ToolCalls {
			running.Go(func() {
				text := "There is no such tool."
				if tool, known := byName[call.Function.Name]; known {
					text = tool.run(ctx, c.Log, json.RawMessage(call.Function.Arguments))
				}
				results[i] = chatMessage{Role: "tool", ToolCallID: call.ID, Content: text}
			})
		}
		running.Wait()
		messages = append(append(messages, message), results...)
	}
	return fmt.Errorf("%w: still using tools after %d rounds", ErrBadAnswer, maxRounds)
}

// round streams one answer, which is text, a wish to use tools, or both.
func (c *Compatible) round(ctx context.Context, name string, request chatRequest, out *writer) (chatMessage, error) {
	message := chatMessage{Role: "assistant"}
	request.Stream, request.StreamOptions = true, map[string]any{"include_usage": true}
	res, err := c.post(ctx, request)
	if err != nil {
		return message, err
	}
	defer func() { _ = res.Body.Close() }()
	var last chatChunk
	finish, refused := "", false
	lines := bufio.NewScanner(res.Body)
	lines.Buffer(nil, maxAnswerSize)
	for lines.Scan() {
		data, found := strings.CutPrefix(lines.Text(), "data:")
		if data = strings.TrimSpace(data); !found || data == "[DONE]" {
			continue
		}
		var chunk chatChunk
		if err := decode(data, &chunk); err != nil {
			return message, err
		}
		if chunk.Usage.PromptTokens > 0 {
			last = chunk
		}
		if len(chunk.Choices) == 0 {
			continue
		}
		choice := chunk.Choices[0]
		if choice.FinishReason != "" {
			finish = choice.FinishReason
		}
		refused = refused || choice.Delta.Refusal != ""
		message.Content += choice.Delta.Content
		out.text(choice.Delta.Content)
		for _, piece := range choice.Delta.ToolCalls {
			// A new ID starts a call; pieces without one, or with the same, go on with its arguments.
			if n := len(message.ToolCalls); n == 0 || (piece.ID != "" && piece.ID != message.ToolCalls[n-1].ID) {
				piece.Type = "function"
				message.ToolCalls = append(message.ToolCalls, piece)
				out.tool(piece.Function.Name)
				continue
			}
			message.ToolCalls[len(message.ToolCalls)-1].Function.Arguments += piece.Function.Arguments
		}
	}
	if err := lines.Err(); err != nil {
		return message, fmt.Errorf("%w: %w", ErrUnavailable, err)
	}
	c.Log.Info("ai answer", "question", name, "model", c.Model, "stop_reason", finish,
		"input_tokens", last.Usage.PromptTokens, "output_tokens", last.Usage.CompletionTokens)
	switch {
	case refused || finish == "content_filter":
		return message, ErrRefused
	case finish != "stop" && finish != "tool_calls": // empty when the stream broke off
		return message, fmt.Errorf("%w: stopped by %q", ErrBadAnswer, finish)
	}
	return message, nil
}
