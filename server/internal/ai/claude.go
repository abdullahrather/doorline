package ai

import (
	"context"
	"fmt"
	"log/slog"
	"strings"

	"github.com/anthropics/anthropic-sdk-go/v2"
	"github.com/anthropics/anthropic-sdk-go/v2/option"
)

// DefaultClaudeModel answers when no other model is set.
const DefaultClaudeModel = string(anthropic.ModelClaudeOpus5_5)

// Claude asks Anthropic's API.
type Claude struct {
	client anthropic.Client
	model  string
	log    *slog.Logger
}

// NewClaude asks model with an API key. baseURL is empty except in tests.
func NewClaude(key, model, baseURL string, log *slog.Logger) *Claude {
	// Only the key given here counts, never a sign-in found on the machine.
	opts := []option.RequestOption{option.WithoutEnvironmentDefaults(), option.WithAPIKey(key)}
	if baseURL != "" {
		opts = append(opts, option.WithBaseURL(baseURL))
	}
	return &Claude{client: anthropic.NewClient(opts...), model: model, log: log}
}

// Ask implements Asker.
func (c *Claude) Ask(ctx context.Context, q Question, out any) error {
	ctx, cancel := context.WithTimeout(ctx, timeout)
	defer cancel()
	message, err := c.client.Beta.Messages.New(ctx, anthropic.BetaMessageNewParams{
		Model:     anthropic.Model(c.model),
		MaxTokens: maxTokens,
		System:    []anthropic.BetaTextBlockParam{{Text: q.System}},
		Messages:  []anthropic.BetaMessageParam{anthropic.NewBetaUserMessage(anthropic.NewBetaTextBlock(q.User))},
		OutputConfig: anthropic.BetaOutputConfigParam{
			Effort: anthropic.BetaOutputConfigEffortMedium,
			Format: anthropic.BetaJSONOutputFormatParam{Schema: q.Schema},
		},
		// A question one model's safety checks decline by mistake goes to another one.
		Betas:     []anthropic.AnthropicBeta{anthropic.AnthropicBetaServerSideFallback2026_07_01},
		Fallbacks: anthropic.BetaFallbacksParamOfDefault(),
	})
	if err != nil {
		return fmt.Errorf("%w: %w", ErrUnavailable, err)
	}
	c.log.Info("ai answer", "question", q.Name, "model", message.Model, "stop_reason", message.StopReason,
		"input_tokens", message.Usage.InputTokens, "output_tokens", message.Usage.OutputTokens)
	switch message.StopReason {
	case anthropic.BetaStopReasonEndTurn:
	case anthropic.BetaStopReasonRefusal:
		return ErrRefused
	default:
		return fmt.Errorf("%w: stopped by %s", ErrBadAnswer, message.StopReason)
	}
	var answer strings.Builder
	for _, block := range message.Content {
		if block.Type == "text" {
			answer.WriteString(block.Text)
		}
	}
	return decode(answer.String(), out)
}
