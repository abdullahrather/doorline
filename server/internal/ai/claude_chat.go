package ai

import (
	"context"
	"encoding/json"
	"fmt"
	"log/slog"

	"github.com/anthropics/anthropic-sdk-go/v2"
)

// claudeTool is a Tool as the SDK's tool runner takes it.
type claudeTool struct {
	tool Tool
	log  *slog.Logger
}

func (t claudeTool) Name() string        { return t.tool.Name }
func (t claudeTool) Description() string { return t.tool.Description }

func (t claudeTool) InputSchema() anthropic.BetaToolInputSchemaParam {
	return anthropic.BetaToolInputSchemaParam{Properties: t.tool.Properties, Required: t.tool.required()}
}

func (t claudeTool) Execute(ctx context.Context, input json.RawMessage) ([]anthropic.BetaToolResultBlockParamContentUnion, error) {
	text := t.tool.run(ctx, t.log, input)
	return []anthropic.BetaToolResultBlockParamContentUnion{{OfText: &anthropic.BetaTextBlockParam{Text: text}}}, nil
}

// Chat implements Chatter.
func (c *Claude) Chat(ctx context.Context, conversation Conversation, emit func(Event)) error {
	ctx, cancel := context.WithTimeout(ctx, chatTimeout)
	defer cancel()
	tools := make([]anthropic.BetaTool, 0, len(conversation.Tools))
	for _, tool := range conversation.Tools {
		tools = append(tools, claudeTool{tool, c.log})
	}
	turns := make([]anthropic.BetaMessageParam, 0, len(conversation.Turns))
	for _, turn := range conversation.Turns {
		text := []anthropic.BetaContentBlockParamUnion{anthropic.NewBetaTextBlock(turn.Text)}
		if turn.Model {
			turns = append(turns, anthropic.BetaMessageParam{OfAssistant: &anthropic.BetaAssistantMessageParam{Content: text}})
		} else {
			turns = append(turns, anthropic.NewBetaUserMessage(text...))
		}
	}
	runner := c.client.Beta.Messages.NewToolRunnerStreaming(tools, anthropic.BetaToolRunnerParams{
		BetaMessageNewParams: anthropic.BetaMessageNewParams{
			Model:        anthropic.Model(c.model),
			MaxTokens:    maxTokens,
			System:       []anthropic.BetaTextBlockParam{{Text: conversation.System}},
			Messages:     turns,
			OutputConfig: anthropic.BetaOutputConfigParam{Effort: anthropic.BetaOutputConfigEffortMedium},
			// Each round sends what the one before did and more.
			CacheControl: anthropic.NewBetaCacheControlEphemeralParam(),
			Betas:        []anthropic.AnthropicBeta{anthropic.AnthropicBetaServerSideFallback2026_07_01},
			Fallbacks:    anthropic.BetaFallbacksParamOfDefault(),
		},
		MaxIterations: maxRounds,
		// Otherwise the API would keep the conversation between the rounds.
		DisableThread: true,
	})
	out := writer{emit: emit}
	for !runner.IsCompleted() {
		for event, err := range runner.NextStreaming(ctx) {
			if err != nil {
				return fmt.Errorf("%w: %w", ErrUnavailable, err)
			}
			switch event.Type {
			case "content_block_start":
				if event.ContentBlock.Type == "tool_use" {
					out.tool(event.ContentBlock.Name)
				}
			case "content_block_delta":
				if event.Delta.Type == "text_delta" {
					out.text(event.Delta.Text)
				}
			}
		}
		if message := runner.LastMessage(); message != nil {
			c.log.Info("ai answer", "question", conversation.Name, "model", message.Model, "stop_reason", message.StopReason,
				"input_tokens", message.Usage.InputTokens, "cached_tokens", message.Usage.CacheReadInputTokens, "output_tokens", message.Usage.OutputTokens)
		}
	}
	message := runner.LastMessage()
	switch {
	case message == nil:
		return fmt.Errorf("%w: no answer", ErrBadAnswer)
	case message.StopReason == anthropic.BetaStopReasonRefusal:
		return ErrRefused
	case message.StopReason != anthropic.BetaStopReasonEndTurn:
		return fmt.Errorf("%w: stopped by %s", ErrBadAnswer, message.StopReason)
	case !out.written:
		return fmt.Errorf("%w: no text", ErrBadAnswer)
	}
	return nil
}
