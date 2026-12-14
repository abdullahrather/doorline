// Package config reads the server's settings from the environment.
package config

import (
	"fmt"
	"os"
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
	if c.DatabaseURL == "" {
		return c, fmt.Errorf("DATABASE_URL is not set")
	}
	if c.RedisURL == "" {
		return c, fmt.Errorf("REDIS_URL is not set")
	}
	return c, nil
}
