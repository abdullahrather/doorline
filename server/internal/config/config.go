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
}

// FromEnv reads the settings. DATABASE_URL and REDIS_URL are required.
func FromEnv() (Config, error) {
	c := Config{
		Addr:        os.Getenv("ADDR"),
		DatabaseURL: os.Getenv("DATABASE_URL"),
		RedisURL:    os.Getenv("REDIS_URL"),
	}
	if c.Addr == "" {
		c.Addr = ":8200"
	}
	if c.DatabaseURL == "" {
		return c, fmt.Errorf("DATABASE_URL is not set")
	}
	if c.RedisURL == "" {
		return c, fmt.Errorf("REDIS_URL is not set")
	}
	return c, nil
}
