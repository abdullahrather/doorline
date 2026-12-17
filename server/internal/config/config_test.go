package config

import (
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
