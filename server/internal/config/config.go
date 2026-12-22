// Package config reads the server's settings from the environment.
package config

import (
	"encoding/base64"
	"fmt"
	"net/netip"
	"os"
	"strconv"
	"strings"

	"github.com/abdullahrather/doorline/server/internal/tickets"
)

// Config holds what the server needs to start.
type Config struct {
	// Addr is where the HTTP server listens, such as ":8200".
	Addr string
	// DatabaseURL is a PostgreSQL connection string.
	DatabaseURL string
	// RedisURL is a Redis connection string, such as "redis://localhost:6381/0".
	RedisURL string
	// WebURL is the website's address, for links in emails.
	WebURL string
	// SMTPAddr is the mail server as host:port; MailFrom the sender, such as "Doorline <no-reply@example.com>".
	SMTPAddr string
	MailFrom string
	// TrustedProxies, from TRUSTED_PROXIES, are the addresses whose X-Forwarded-For header is
	// believed, such as the website's server: comma-separated, as 10.0.0.5 or 172.16.0.0/12.
	TrustedProxies []netip.Prefix
	// StripeSecretKey takes payments (a test-mode key takes test payments); without it, paid
	// orders can't be paid. StripeWebhookSecret checks Stripe's calls to /stripe/webhook.
	StripeSecretKey     string
	StripeWebhookSecret string
	// AnthropicKey turns the AI features on with Claude; AIBaseURL with a server that has an
	// OpenAI-compatible API instead, such as Ollama's http://localhost:11434/v1. With neither they
	// are off. AIModel is the model to ask: needed with AIBaseURL, Claude Opus by default.
	AnthropicKey string
	AIBaseURL    string
	AIModel      string
	// AIKey and AIReasoningEffort, both optional, go to the AIBaseURL server.
	AIKey             string
	AIReasoningEffort string
	// TicketKeySecret, from TICKET_KEY_SECRET in base64, seals the keys that sign tickets in the
	// database; without it they are stored unencrypted.
	TicketKeySecret []byte
	// QueueProofBits, from QUEUE_PROOF_BITS, is how hard the puzzle to join a waiting room is:
	// 16 by default (about 65,000 hashes, a second or two on a phone); lower for load tests.
	QueueProofBits int
}

// FromEnv reads the settings. DATABASE_URL and REDIS_URL are required.
func FromEnv() (Config, error) {
	c := Config{
		Addr:        os.Getenv("ADDR"),
		DatabaseURL: os.Getenv("DATABASE_URL"),
		RedisURL:    os.Getenv("REDIS_URL"),
		WebURL:      os.Getenv("WEB_URL"),
		SMTPAddr:    os.Getenv("SMTP_ADDR"),
		MailFrom:    os.Getenv("MAIL_FROM"),

		StripeSecretKey:     os.Getenv("STRIPE_SECRET_KEY"),
		StripeWebhookSecret: os.Getenv("STRIPE_WEBHOOK_SECRET"),

		AnthropicKey:      os.Getenv("ANTHROPIC_API_KEY"),
		AIBaseURL:         os.Getenv("AI_BASE_URL"),
		AIModel:           os.Getenv("AI_MODEL"),
		AIKey:             os.Getenv("AI_API_KEY"),
		AIReasoningEffort: os.Getenv("AI_REASONING_EFFORT"),
	}
	defaults := map[*string]string{
		&c.Addr:     ":8200",
		&c.WebURL:   "http://localhost:3000",
		&c.SMTPAddr: "localhost:1026",
		&c.MailFrom: "Doorline <no-reply@doorline.example>",
	}
	for field, value := range defaults {
		if *field == "" {
			*field = value
		}
	}
	for _, entry := range strings.Split(os.Getenv("TRUSTED_PROXIES"), ",") {
		entry = strings.TrimSpace(entry)
		if entry == "" {
			continue
		}
		prefix, err := netip.ParsePrefix(entry)
		if err != nil {
			addr, addrErr := netip.ParseAddr(entry)
			if addrErr != nil {
				return c, fmt.Errorf("TRUSTED_PROXIES: %q is not an address or a range", entry)
			}
			prefix = netip.PrefixFrom(addr, addr.BitLen())
		}
		c.TrustedProxies = append(c.TrustedProxies, prefix.Masked())
	}
	if v := os.Getenv("TICKET_KEY_SECRET"); v != "" {
		secret, err := base64.StdEncoding.DecodeString(v)
		if err != nil || len(secret) != tickets.SecretSize {
			return c, fmt.Errorf("TICKET_KEY_SECRET is not %d bytes in base64: make one with openssl rand -base64 %d", tickets.SecretSize, tickets.SecretSize)
		}
		c.TicketKeySecret = secret
	}
	c.QueueProofBits = 16
	if v := os.Getenv("QUEUE_PROOF_BITS"); v != "" {
		bits, err := strconv.Atoi(v)
		if err != nil || bits < 0 || bits > 32 {
			return c, fmt.Errorf("QUEUE_PROOF_BITS: %q is not a number from 0 to 32", v)
		}
		c.QueueProofBits = bits
	}
	if c.StripeSecretKey != "" && c.StripeWebhookSecret == "" {
		return c, fmt.Errorf("STRIPE_WEBHOOK_SECRET is not set: without it, paid orders would never be confirmed")
	}
	if c.AnthropicKey != "" && c.AIBaseURL != "" {
		return c, fmt.Errorf("ANTHROPIC_API_KEY and AI_BASE_URL are both set: choose one")
	}
	if c.AIBaseURL != "" && c.AIModel == "" {
		return c, fmt.Errorf("AI_MODEL is not set: AI_BASE_URL needs the name of a model")
	}
	if c.DatabaseURL == "" {
		return c, fmt.Errorf("DATABASE_URL is not set")
	}
	if c.RedisURL == "" {
		return c, fmt.Errorf("REDIS_URL is not set")
	}
	return c, nil
}
