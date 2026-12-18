// Package live tells whoever follows an event that its sales or check-ins changed. It uses Redis
// pub/sub, so a change on one server process reaches followers on every other.
package live

import (
	"context"

	"github.com/google/uuid"
	"github.com/redis/go-redis/v9"
)

// Hub publishes and follows changes.
type Hub struct {
	Redis *redis.Client
}

func channel(eventID uuid.UUID) string { return "live:event:" + eventID.String() }

// Changed tells the event's followers something changed. It is best-effort: followers also
// refresh on their own now and then, so a lost message only delays them.
func (h Hub) Changed(ctx context.Context, eventID uuid.UUID) error {
	return h.Redis.Publish(ctx, channel(eventID), "").Err()
}

// Follow returns a channel that receives a value after each change to the event, until ctx ends.
// Changes that come while the last one is still unread are folded into it.
func (h Hub) Follow(ctx context.Context, eventID uuid.UUID) (<-chan struct{}, error) {
	sub := h.Redis.Subscribe(ctx, channel(eventID))
	// Waits for Redis to confirm, so no change made after Follow returns is missed.
	if _, err := sub.Receive(ctx); err != nil {
		_ = sub.Close()
		return nil, err
	}
	changes := make(chan struct{}, 1)
	go func() {
		defer func() { _ = sub.Close() }()
		messages := sub.Channel()
		for {
			select {
			case <-ctx.Done():
				return
			case _, ok := <-messages:
				if !ok {
					return
				}
				select {
				case changes <- struct{}{}:
				default:
				}
			}
		}
	}()
	return changes, nil
}
