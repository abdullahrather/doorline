// Package ratelimit counts attempts in Redis, so every server process shares the count.
package ratelimit

import (
	"context"
	"time"

	"github.com/redis/go-redis/v9"
)

// Limiter allows a number of attempts per key in a fixed window.
type Limiter struct {
	Redis  *redis.Client
	Limit  int64
	Window time.Duration
}

// Allow counts an attempt for key and reports whether it is within the limit.
func (l Limiter) Allow(ctx context.Context, key string) (bool, error) {
	key = "ratelimit:" + key
	pipe := l.Redis.TxPipeline()
	count := pipe.Incr(ctx, key)
	pipe.ExpireNX(ctx, key, l.Window)
	if _, err := pipe.Exec(ctx); err != nil {
		return false, err
	}
	return count.Val() <= l.Limit, nil
}
