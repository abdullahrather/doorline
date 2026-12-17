// Package config reads the server's settings from the environment.
package config

import (
	"fmt"
	"net/netip"
	"os"
	"strings"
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
	if c.StripeSecretKey != "" && c.StripeWebhookSecret == "" {
		return c, fmt.Errorf("STRIPE_WEBHOOK_SECRET is not set: without it, paid orders would never be confirmed")
	}
	if c.DatabaseURL == "" {
		return c, fmt.Errorf("DATABASE_URL is not set")
	}
	if c.RedisURL == "" {
		return c, fmt.Errorf("REDIS_URL is not set")
	}
	return c, nil
}
