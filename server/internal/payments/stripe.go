// Package payments takes payments with Stripe.
package payments

import (
	"context"
	"encoding/json"
	"fmt"
	"strings"

	"github.com/google/uuid"
	"github.com/stripe/stripe-go/v87"
	"github.com/stripe/stripe-go/v87/webhook"
)

// Stripe takes payments with a Stripe account's secret key. Test-mode keys take test payments only.
type Stripe struct {
	client        *stripe.Client
	webhookSecret string
}

// NewStripe uses the secret key and the webhook endpoint's signing secret. url replaces Stripe's
// API address, for tests; empty uses Stripe.
func NewStripe(secretKey, webhookSecret, url string) *Stripe {
	var opts []stripe.ClientOption
	if url != "" {
		opts = append(opts, stripe.WithBackends(stripe.NewBackendsWithConfig(&stripe.BackendConfig{URL: stripe.String(url)})))
	}
	return &Stripe{client: stripe.NewClient(secretKey, opts...), webhookSecret: webhookSecret}
}

// Start begins paying amount, in the currency's minor unit, for an order. The order's ID is the
// idempotency key, so asking twice gives the same PaymentIntent.
func (s *Stripe) Start(ctx context.Context, orderID uuid.UUID, amountMinor int64, currency string) (intentID, clientSecret string, err error) {
	params := &stripe.PaymentIntentCreateParams{
		Amount:                  stripe.Int64(amountMinor),
		Currency:                stripe.String(strings.ToLower(currency)),
		AutomaticPaymentMethods: &stripe.PaymentIntentCreateAutomaticPaymentMethodsParams{Enabled: stripe.Bool(true)},
	}
	params.AddMetadata("order_id", orderID.String())
	params.SetIdempotencyKey("order-" + orderID.String())
	intent, err := s.client.V1PaymentIntents.Create(ctx, params)
	if err != nil {
		return "", "", fmt.Errorf("stripe: create payment intent: %w", err)
	}
	return intent.ID, intent.ClientSecret, nil
}

// ClientSecret gives the client secret of a payment started before.
func (s *Stripe) ClientSecret(ctx context.Context, intentID string) (string, error) {
	intent, err := s.client.V1PaymentIntents.Retrieve(ctx, intentID, nil)
	if err != nil {
		return "", fmt.Errorf("stripe: retrieve payment intent: %w", err)
	}
	return intent.ClientSecret, nil
}

// Refund sends amount of a payment back. Asking twice with the same key refunds once.
func (s *Stripe) Refund(ctx context.Context, intentID string, amountMinor int64, key string) error {
	params := &stripe.RefundCreateParams{PaymentIntent: stripe.String(intentID), Amount: stripe.Int64(amountMinor)}
	params.SetIdempotencyKey(key)
	if _, err := s.client.V1Refunds.Create(ctx, params); err != nil {
		return fmt.Errorf("stripe: refund: %w", err)
	}
	return nil
}

// Event reads a webhook call after checking its signature, and gives the event's ID and type, and
// the PaymentIntent's ID for payment_intent events.
func (s *Stripe) Event(payload []byte, signature string) (eventID, eventType, intentID string, err error) {
	// Only the IDs are read, so events in another API version than the library's are fine.
	event, err := webhook.ConstructEventWithOptions(payload, signature, s.webhookSecret, webhook.ConstructEventOptions{IgnoreAPIVersionMismatch: true})
	if err != nil {
		return "", "", "", err
	}
	if strings.HasPrefix(string(event.Type), "payment_intent.") {
		var object struct {
			ID string `json:"id"`
		}
		if err := json.Unmarshal(event.Data.Raw, &object); err != nil {
			return "", "", "", fmt.Errorf("stripe: read %s: %w", event.Type, err)
		}
		intentID = object.ID
	}
	return event.ID, string(event.Type), intentID, nil
}
