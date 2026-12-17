// Package queue is the virtual waiting room for big on-sales. Buyers join an event's queue in
// the order they arrive and are let in at the rate the organiser set; once in, their queue
// token lets them order for a while. Everything lives in Redis, so every server process shares it.
package queue

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"math/bits"
	"time"

	"github.com/redis/go-redis/v9"
)

// ErrProof means the challenge is unknown, used, for another event, or the nonce doesn't solve it.
var ErrProof = errors.New("queue: the proof of work doesn't hold")

// Room keeps the queues.
type Room struct {
	Redis *redis.Client
	// ProofBits is how many leading zero bits sha256(challenge + nonce) must have to join:
	// each bit doubles the work a buyer's device does, about 65,000 hashes at 16.
	ProofBits int
	// PassFor is how long a buyer may order after being let in.
	PassFor time.Duration
	// Now is the clock; time.Now when nil.
	Now func() time.Time
}

// Status is where a buyer is in the queue.
type Status struct {
	// Ahead is how many buyers will be let in before this one; 0 once in.
	Ahead int64
	// In says the buyer may order.
	In bool
}

const (
	challengeFor = 5 * time.Minute
	// waitFor is how long a place in the queue is kept for a buyer not let in yet.
	waitFor = 12 * time.Hour
)

func key(eventID, name string) string { return "queue:" + eventID + ":" + name }

func (r Room) now() time.Time {
	if r.Now != nil {
		return r.Now()
	}
	return time.Now()
}

// Challenge returns a new puzzle a buyer solves to join the event's queue.
func (r Room) Challenge(ctx context.Context, eventID string) (string, error) {
	challenge := rand.Text()
	return challenge, r.Redis.Set(ctx, "queue:challenge:"+challenge, eventID, challengeFor).Err()
}

// Solves reports whether nonce solves challenge at the given difficulty.
func Solves(challenge, nonce string, proofBits int) bool {
	sum := sha256.Sum256([]byte(challenge + nonce))
	zeros := 0
	for _, b := range sum {
		if b != 0 {
			zeros += bits.LeadingZeros8(b)
			break
		}
		zeros += 8
	}
	return zeros >= proofBits
}

// advance lets buyers in at perMinute since it last ran, never more than have joined, so the
// rate doesn't build up while nobody waits. With join set, it then adds a buyer at the end.
// KEYS: joined, admitted, clock. ARGV: perMinute, now in milliseconds, join (1 or 0).
// It returns how many have been let in, and the joined buyer's number when join is set.
var advance = redis.NewScript(`
local joined = tonumber(redis.call('GET', KEYS[1]) or '0')
local admitted = tonumber(redis.call('GET', KEYS[2]) or '0')
local rate, now = tonumber(ARGV[1]), tonumber(ARGV[2])
local clock = tonumber(redis.call('GET', KEYS[3]) or ARGV[2])
local add = math.floor((now - clock) * rate / 60000)
if add > 0 then
  admitted = math.min(admitted + add, joined)
  clock = clock + math.floor(add * 60000 / rate)
end
if admitted >= joined or clock > now then clock = now end
local number = 0
if ARGV[3] == '1' then
  joined = joined + 1
  number = joined
  redis.call('SET', KEYS[1], joined)
end
redis.call('SET', KEYS[2], admitted)
redis.call('SET', KEYS[3], clock)
return {admitted, number}
`)

func (r Room) run(ctx context.Context, eventID string, perMinute int, join bool) (admitted, number int64, err error) {
	flag := "0"
	if join {
		flag = "1"
	}
	out, err := advance.Run(ctx, r.Redis, []string{key(eventID, "joined"), key(eventID, "admitted"), key(eventID, "clock")},
		perMinute, r.now().UnixMilli(), flag).Int64Slice()
	if err != nil {
		return 0, 0, err
	}
	return out[0], out[1], nil
}

// Join puts a buyer who solved a challenge at the end of the event's queue and returns their token.
func (r Room) Join(ctx context.Context, eventID string, perMinute int, challenge, nonce string) (string, Status, error) {
	owner, err := r.Redis.GetDel(ctx, "queue:challenge:"+challenge).Result()
	if errors.Is(err, redis.Nil) || err == nil && (owner != eventID || !Solves(challenge, nonce, r.ProofBits)) {
		return "", Status{}, ErrProof
	}
	if err != nil {
		return "", Status{}, err
	}
	admitted, number, err := r.run(ctx, eventID, perMinute, true)
	if err != nil {
		return "", Status{}, err
	}
	token := rand.Text()
	if err := r.Redis.Set(ctx, key(eventID, "buyer:"+hash(token)), number, waitFor).Err(); err != nil {
		return "", Status{}, err
	}
	return token, status(number, admitted), nil
}

// Check says where the buyer with token is, or redis.Nil when the token is unknown or has run out.
// The first time it finds them let in, their pass starts: it lasts PassFor from then.
func (r Room) Check(ctx context.Context, eventID string, perMinute int, token string) (Status, error) {
	buyer := key(eventID, "buyer:"+hash(token))
	number, err := r.Redis.Get(ctx, buyer).Int64()
	if err != nil {
		return Status{}, err
	}
	admitted, _, err := r.run(ctx, eventID, perMinute, false)
	if err != nil {
		return Status{}, err
	}
	s := status(number, admitted)
	if s.In {
		// Only ever shortens the time left, so checking again doesn't stretch the pass.
		if err := r.Redis.ExpireLT(ctx, buyer, r.PassFor).Err(); err != nil {
			return Status{}, err
		}
	}
	return s, nil
}

func status(number, admitted int64) Status {
	if number <= admitted {
		return Status{In: true}
	}
	return Status{Ahead: number - admitted - 1}
}

// hash keeps tokens out of Redis, as sessions keep them out of the database.
func hash(token string) string {
	sum := sha256.Sum256([]byte(token))
	return hex.EncodeToString(sum[:])
}

// Wait is about how long a buyer with ahead others before them waits at perMinute.
func Wait(ahead int64, perMinute int) time.Duration {
	return time.Duration(ahead+1) * time.Minute / time.Duration(perMinute)
}
