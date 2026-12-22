package config

import (
	"bytes"
	"encoding/base64"
	"net/netip"
	"reflect"
	"testing"
)

func TestTrustedProxies(t *testing.T) {
	t.Setenv("DATABASE_URL", "postgres://x")
	t.Setenv("REDIS_URL", "redis://x")
	t.Setenv("TRUSTED_PROXIES", " 172.16.0.0/12, 10.0.0.5 ,, ::1 ")
	c, err := FromEnv()
	want := []netip.Prefix{netip.MustParsePrefix("172.16.0.0/12"), netip.MustParsePrefix("10.0.0.5/32"), netip.MustParsePrefix("::1/128")}
	if err != nil || !reflect.DeepEqual(c.TrustedProxies, want) {
		t.Fatalf("TrustedProxies = %v, %v", c.TrustedProxies, err)
	}

	t.Setenv("TRUSTED_PROXIES", "the website")
	if _, err := FromEnv(); err == nil {
		t.Fatal("a name that isn't an address was accepted")
	}
}

func TestStripeNeedsItsWebhookSecret(t *testing.T) {
	t.Setenv("DATABASE_URL", "postgres://x")
	t.Setenv("REDIS_URL", "redis://x")
	t.Setenv("STRIPE_SECRET_KEY", "sk_test_x")
	t.Setenv("STRIPE_WEBHOOK_SECRET", "")
	if _, err := FromEnv(); err == nil {
		t.Fatal("a Stripe key without a webhook secret was accepted: paid orders would never be confirmed")
	}
	t.Setenv("STRIPE_WEBHOOK_SECRET", "whsec_x")
	if c, err := FromEnv(); err != nil || c.StripeSecretKey != "sk_test_x" || c.StripeWebhookSecret != "whsec_x" {
		t.Fatalf("FromEnv = %+v, %v", c, err)
	}
}

func TestQueueProofBits(t *testing.T) {
	t.Setenv("DATABASE_URL", "postgres://x")
	t.Setenv("REDIS_URL", "redis://x")
	t.Setenv("QUEUE_PROOF_BITS", "")
	if c, err := FromEnv(); err != nil || c.QueueProofBits != 16 {
		t.Fatalf("default: %d, %v", c.QueueProofBits, err)
	}
	t.Setenv("QUEUE_PROOF_BITS", "4")
	if c, err := FromEnv(); err != nil || c.QueueProofBits != 4 {
		t.Fatalf("4: %d, %v", c.QueueProofBits, err)
	}
	for _, v := range []string{"-1", "33", "hard"} {
		t.Setenv("QUEUE_PROOF_BITS", v)
		if _, err := FromEnv(); err == nil {
			t.Fatalf("%q was accepted", v)
		}
	}
}

func TestOneAIModel(t *testing.T) {
	tests := []struct {
		name, claudeKey, baseURL, model string
		valid                           bool
	}{
		{"off", "", "", "", true},
		{"claude", "key", "", "", true},
		{"compatible", "", "http://localhost:11434/v1", "local", true},
		{"compatible without a model", "", "http://localhost:11434/v1", "", false},
		{"both", "key", "http://localhost:11434/v1", "local", false},
	}
	t.Setenv("DATABASE_URL", "postgres://x")
	t.Setenv("REDIS_URL", "redis://x")
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			t.Setenv("ANTHROPIC_API_KEY", tt.claudeKey)
			t.Setenv("AI_BASE_URL", tt.baseURL)
			t.Setenv("AI_MODEL", tt.model)
			c, err := FromEnv()
			if (err == nil) != tt.valid {
				t.Fatalf("FromEnv: %v", err)
			}
			if c.AnthropicKey != tt.claudeKey || c.AIBaseURL != tt.baseURL || c.AIModel != tt.model {
				t.Fatalf("FromEnv = %+v", c)
			}
		})
	}
}

func TestTicketKeySecret(t *testing.T) {
	t.Setenv("DATABASE_URL", "postgres://x")
	t.Setenv("REDIS_URL", "redis://x")
	secret := bytes.Repeat([]byte{7}, 32)
	t.Setenv("TICKET_KEY_SECRET", base64.StdEncoding.EncodeToString(secret))
	if c, err := FromEnv(); err != nil || !bytes.Equal(c.TicketKeySecret, secret) {
		t.Fatalf("TicketKeySecret = %x, %v", c.TicketKeySecret, err)
	}
	for _, v := range []string{"not base64!", base64.StdEncoding.EncodeToString(secret[:16])} {
		t.Setenv("TICKET_KEY_SECRET", v)
		if _, err := FromEnv(); err == nil {
			t.Fatalf("%q was accepted", v)
		}
	}
}
