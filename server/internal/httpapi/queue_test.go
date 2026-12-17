package httpapi

import (
	"strconv"
	"testing"
	"time"

	"github.com/abdullahrather/doorline/server/internal/queue"
)

// joinRoom solves a challenge for the event's waiting room and joins it, returning the token and place.
func (a *testAPI) joinRoom(slug string) (string, map[string]any) {
	a.t.Helper()
	c := a.expect("POST", "/public/events/"+slug+"/queue/challenges", "", nil, 201)
	challenge, bits := c["challenge"].(string), int(c["bits"].(float64))
	nonce := 0
	for !queue.Solves(challenge, strconv.Itoa(nonce), bits) {
		nonce++
	}
	place := a.expect("POST", "/public/events/"+slug+"/queue", "", map[string]any{"challenge": challenge, "nonce": strconv.Itoa(nonce)}, 201)
	return place["token"].(string), place
}

func TestWaitingRoomLetsBuyersInTurn(t *testing.T) {
	a := newTestAPI(t)
	now := time.Now()
	a.server.Queue.Now = func() time.Time { return now }
	e := a.publishedEvent(map[string]any{"name": "Standing", "price_minor": 2500, "quantity": 100, "max_per_order": 4})
	standing := e.types["Standing"]
	room := "/public/events/" + e.slug + "/queue"
	orders := "/public/events/" + e.slug + "/orders"

	// No waiting room yet: orders go straight through, and the room says it isn't there.
	if body := a.expect("POST", room+"/challenges", "", nil, 409); errorCode(body) != "no_waiting_room" {
		t.Fatalf("body = %v", body)
	}
	a.expect("POST", orders, "", order("ada@example.com", standing, 1), 201)

	// The organiser turns it on: two buyers a minute.
	event := a.expect("GET", e.base+"/events/"+e.id, e.owner, nil, 200)
	update := map[string]any{"venue_id": event["venue_id"], "name": event["name"], "starts_at": event["starts_at"], "ends_at": event["ends_at"],
		"time_zone": event["time_zone"], "currency": event["currency"], "admit_per_minute": 0}
	if body := a.expect("PUT", e.base+"/events/"+e.id, e.owner, update, 422); field(body, "admit_per_minute") != "out_of_range" {
		t.Fatalf("body = %v", body)
	}
	update["admit_per_minute"] = 2
	if got := a.expect("PUT", e.base+"/events/"+e.id, e.owner, update, 200); got["admit_per_minute"] != float64(2) {
		t.Fatalf("event = %v", got)
	}
	if got := a.expect("GET", "/public/events/"+e.slug, "", nil, 200); got["waiting_room"] != true {
		t.Fatalf("public event = %v", got)
	}

	// Orders now need a buyer let in.
	if body := a.expect("POST", orders, "", order("bea@example.com", standing, 1), 403); errorCode(body) != "waiting_room" {
		t.Fatalf("body = %v", body)
	}
	bad := order("bea@example.com", standing, 1)
	bad["queue_token"] = "made up"
	a.expect("POST", orders, "", bad, 403)

	// A puzzle not solved doesn't get a place.
	c := a.expect("POST", room+"/challenges", "", nil, 201)
	if body := a.expect("POST", room, "", map[string]any{"challenge": c["challenge"], "nonce": "not solved, most likely"}, 422); field(body, "nonce") != "invalid" {
		t.Fatalf("body = %v", body)
	}

	first, place := a.joinRoom(e.slug)
	if place["admitted"] != false || place["ahead"] != float64(0) || place["wait_seconds"] != float64(30) {
		t.Fatalf("first place = %v", place)
	}
	second, place := a.joinRoom(e.slug)
	if place["ahead"] != float64(1) || place["wait_seconds"] != float64(60) {
		t.Fatalf("second place = %v", place)
	}
	withToken := func(email, token string) map[string]any {
		o := order(email, standing, 1)
		o["queue_token"] = token
		return o
	}
	a.expect("POST", orders, "", withToken("bea@example.com", first), 403)

	now = now.Add(30 * time.Second)
	if got := a.expect("GET", room+"/"+first, "", nil, 200); got["admitted"] != true || got["ahead"] != float64(0) || got["wait_seconds"] != float64(0) {
		t.Fatalf("first after 30 s = %v", got)
	}
	if got := a.expect("GET", room+"/"+second, "", nil, 200); got["admitted"] != false || got["ahead"] != float64(0) {
		t.Fatalf("second after 30 s = %v", got)
	}
	a.expect("POST", orders, "", withToken("bea@example.com", first), 201)
	// The pass is good for more than one order while it lasts, but not for the one still waiting.
	a.expect("POST", orders, "", withToken("bea@example.com", first), 201)
	a.expect("POST", orders, "", withToken("cem@example.com", second), 403)

	a.expect("GET", room+"/no-such-token", "", nil, 404)
	a.expect("GET", "/public/events/no-such-event/queue/"+first, "", nil, 404)
}

func TestWaitingRoomChallengesAreLimitedPerCaller(t *testing.T) {
	a := newTestAPI(t)
	e := a.publishedEvent(map[string]any{"name": "Standing", "price_minor": 2500, "quantity": 100, "max_per_order": 4})
	if _, err := a.pool.Exec(t.Context(), "UPDATE events SET admit_per_minute = 100 WHERE id = $1", e.id); err != nil {
		t.Fatal(err)
	}
	for range 30 {
		a.expect("POST", "/public/events/"+e.slug+"/queue/challenges", "", nil, 201)
	}
	if body := a.expect("POST", "/public/events/"+e.slug+"/queue/challenges", "", nil, 429); errorCode(body) != "rate_limited" {
		t.Fatalf("body = %v", body)
	}
}
