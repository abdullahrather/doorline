package queue

import (
	"errors"
	"os"
	"strconv"
	"testing"
	"time"

	"github.com/redis/go-redis/v9"
)

func newRoom(t *testing.T) (*Room, *time.Time) {
	t.Helper()
	url := os.Getenv("TEST_REDIS_URL")
	if url == "" {
		t.Skip("TEST_REDIS_URL is not set")
	}
	opts, err := redis.ParseURL(url)
	if err != nil {
		t.Fatal(err)
	}
	// A database next to it, since go test runs the httpapi tests, which empty theirs, at the same
	// time; never database 0, which the server itself uses.
	if opts.DB == 15 {
		opts.DB = 14
	} else {
		opts.DB++
	}
	rdb := redis.NewClient(opts)
	t.Cleanup(func() { _ = rdb.Close() })
	if err := rdb.FlushDB(t.Context()).Err(); err != nil {
		t.Fatal(err)
	}
	now := time.Date(2027, 7, 1, 10, 0, 0, 0, time.UTC)
	return &Room{Redis: rdb, ProofBits: 8, PassFor: 15 * time.Minute, Now: func() time.Time { return now }}, &now
}

// solve finds a nonce for challenge, as a buyer's device does.
func solve(t *testing.T, challenge string, proofBits int) string {
	t.Helper()
	for n := 0; ; n++ {
		if nonce := strconv.Itoa(n); Solves(challenge, nonce, proofBits) {
			return nonce
		}
	}
}

func (r *Room) join(t *testing.T, eventID string, perMinute int) (string, Status) {
	t.Helper()
	challenge, err := r.Challenge(t.Context(), eventID)
	if err != nil {
		t.Fatal(err)
	}
	token, s, err := r.Join(t.Context(), eventID, perMinute, challenge, solve(t, challenge, r.ProofBits))
	if err != nil {
		t.Fatal(err)
	}
	return token, s
}

func TestBuyersAreLetInInTurnAtTheRate(t *testing.T) {
	r, now := newRoom(t)
	const event, perMinute = "event-a", 60
	var tokens []string
	for i := range 4 {
		token, s := r.join(t, event, perMinute)
		if s != (Status{Ahead: int64(i)}) {
			t.Fatalf("buyer %d joins with %+v", i, s)
		}
		tokens = append(tokens, token)
	}
	check := func(token string) Status {
		t.Helper()
		s, err := r.Check(t.Context(), event, perMinute, token)
		if err != nil {
			t.Fatal(err)
		}
		return s
	}

	*now = now.Add(1500 * time.Millisecond)
	if s := check(tokens[0]); !s.In {
		t.Fatalf("first after 1.5 s: %+v", s)
	}
	if s := check(tokens[1]); s != (Status{Ahead: 0}) {
		t.Fatalf("second after 1.5 s: %+v", s)
	}
	// The half second left over counts towards the next buyer.
	*now = now.Add(500 * time.Millisecond)
	if s := check(tokens[1]); !s.In {
		t.Fatalf("second after 2 s: %+v", s)
	}
	if s := check(tokens[3]); s != (Status{Ahead: 1}) {
		t.Fatalf("fourth after 2 s: %+v", s)
	}
	// Another event's queue is apart.
	if _, s := r.join(t, "event-b", perMinute); s != (Status{}) {
		t.Fatalf("first in another queue: %+v", s)
	}

	// Everyone is in after a while, and the pass then lasts 15 minutes from the first check.
	*now = now.Add(time.Hour)
	for _, token := range tokens {
		if !check(token).In {
			t.Fatal("not in after an hour")
		}
	}
	ttl := r.Redis.TTL(t.Context(), key(event, "buyer:"+hash(tokens[3]))).Val()
	if ttl <= 14*time.Minute || ttl > 15*time.Minute {
		t.Fatalf("the pass lasts %v", ttl)
	}

	// An hour with nobody waiting doesn't let a crowd in at once: they queue at the rate.
	_, s := r.join(t, event, perMinute)
	_, s2 := r.join(t, event, perMinute)
	if s != (Status{}) || s2 != (Status{Ahead: 1}) {
		t.Fatalf("after a quiet hour: %+v %+v", s, s2)
	}

	if _, err := r.Check(t.Context(), event, perMinute, "no such token"); !errors.Is(err, redis.Nil) {
		t.Fatalf("unknown token: %v", err)
	}
	if _, err := r.Check(t.Context(), "event-b", perMinute, tokens[0]); !errors.Is(err, redis.Nil) {
		t.Fatalf("token for another event: %v", err)
	}
}

func TestJoiningTakesASolvedChallengeOnce(t *testing.T) {
	r, _ := newRoom(t)
	challenge, err := r.Challenge(t.Context(), "event-a")
	if err != nil {
		t.Fatal(err)
	}
	nonce := solve(t, challenge, r.ProofBits)
	wrong := "x"
	for Solves(challenge, wrong, r.ProofBits) {
		wrong += "x"
	}
	if _, _, err := r.Join(t.Context(), "event-a", 60, challenge, wrong); !errors.Is(err, ErrProof) {
		t.Fatalf("wrong nonce: %v", err)
	}
	// A failed try uses the challenge up too, so guessing costs a new challenge each time.
	if _, _, err := r.Join(t.Context(), "event-a", 60, challenge, nonce); !errors.Is(err, ErrProof) {
		t.Fatalf("after a failed try: %v", err)
	}

	challenge, _ = r.Challenge(t.Context(), "event-a")
	nonce = solve(t, challenge, r.ProofBits)
	if _, _, err := r.Join(t.Context(), "event-b", 60, challenge, nonce); !errors.Is(err, ErrProof) {
		t.Fatalf("challenge for another event: %v", err)
	}
	challenge, _ = r.Challenge(t.Context(), "event-a")
	nonce = solve(t, challenge, r.ProofBits)
	if _, _, err := r.Join(t.Context(), "event-a", 60, challenge, nonce); err != nil {
		t.Fatal(err)
	}
	if _, _, err := r.Join(t.Context(), "event-a", 60, challenge, nonce); !errors.Is(err, ErrProof) {
		t.Fatalf("the same challenge twice: %v", err)
	}
	if _, _, err := r.Join(t.Context(), "event-a", 60, "never issued", "0"); !errors.Is(err, ErrProof) {
		t.Fatalf("a made-up challenge: %v", err)
	}
}

func TestSolvesCountsLeadingZeroBits(t *testing.T) {
	// sha256("abc" + "") starts with 0xba: no leading zero bits.
	if !Solves("abc", "", 0) || Solves("abc", "", 1) {
		t.Fatal("abc")
	}
}
