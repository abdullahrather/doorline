package httpapi

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"testing"
)

type fakePinger struct{ err error }

func (f fakePinger) Ping(context.Context) error { return f.err }

// fakeDB answers only the health check's ping.
type fakeDB struct {
	Database
	err error
}

func (f fakeDB) Ping(context.Context) error { return f.err }

func TestHealth(t *testing.T) {
	down := errors.New("connection refused")
	cases := []struct {
		name       string
		db, redis  error
		wantStatus int
		want       map[string]string
	}{
		{"all up", nil, nil, http.StatusOK, map[string]string{"database": "ok", "redis": "ok"}},
		{"database down", down, nil, http.StatusServiceUnavailable, map[string]string{"database": "unreachable", "redis": "ok"}},
		{"redis down", nil, down, http.StatusServiceUnavailable, map[string]string{"database": "ok", "redis": "unreachable"}},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			s := &Server{DB: fakeDB{err: tc.db}, Redis: fakePinger{tc.redis}, Log: slog.New(slog.NewTextHandler(io.Discard, nil))}
			rec := httptest.NewRecorder()
			s.Handler().ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/healthz", nil))

			if rec.Code != tc.wantStatus {
				t.Fatalf("status = %d, want %d", rec.Code, tc.wantStatus)
			}
			var got map[string]string
			if err := json.NewDecoder(rec.Body).Decode(&got); err != nil {
				t.Fatal(err)
			}
			for key, value := range tc.want {
				if got[key] != value {
					t.Errorf("%s = %q, want %q", key, got[key], value)
				}
			}
		})
	}
}
