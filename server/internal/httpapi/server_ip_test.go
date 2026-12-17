package httpapi

import (
	"net/http/httptest"
	"net/netip"
	"testing"
)

func TestCallerAddress(t *testing.T) {
	s := &Server{TrustedProxies: []netip.Prefix{netip.MustParsePrefix("10.0.0.0/8"), netip.MustParsePrefix("192.0.2.1/32")}}
	for _, c := range []struct{ name, remote, forwarded, want string }{
		{"a direct caller", "198.51.100.4:5000", "", "198.51.100.4"},
		{"a direct caller can't name someone else", "198.51.100.4:5000", "203.0.113.7", "198.51.100.4"},
		{"a trusted proxy names its caller", "192.0.2.1:5000", "203.0.113.7", "203.0.113.7"},
		{"a name the caller made up stays out", "192.0.2.1:5000", "6.6.6.6, 203.0.113.7", "203.0.113.7"},
		{"trusted proxies in a row are passed", "10.0.0.2:5000", "203.0.113.7, 10.0.0.9", "203.0.113.7"},
		{"a trusted proxy without the header", "192.0.2.1:5000", "", "192.0.2.1"},
		{"a broken entry ends the walk", "192.0.2.1:5000", "203.0.113.7, not-an-address", "192.0.2.1"},
		{"IPv6", "[2001:db8::1]:5000", "", "2001:db8::1"},
		{"an IPv4 address written as IPv6", "[::ffff:192.0.2.1]:5000", "203.0.113.7", "203.0.113.7"},
	} {
		r := httptest.NewRequest("GET", "/", nil)
		r.RemoteAddr = c.remote
		if c.forwarded != "" {
			r.Header.Set("X-Forwarded-For", c.forwarded)
		}
		if got := s.callerAddress(r); got != c.want {
			t.Errorf("%s: got %s, want %s", c.name, got, c.want)
		}
	}
}
