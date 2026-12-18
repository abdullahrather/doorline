# Load testing: the ticket rush

Doorline has to stay correct when far more people want tickets than there are. No ticket may be sold twice, holds must free their tickets on time, and answers must stay fast. [`load/rush.js`](../load/rush.js) is a [k6](https://k6.io) scenario for exactly that. Each simulated buyer:

1. opens the event;
2. joins the waiting room if the event has one: it solves the puzzle, queues and waits to be let in;
3. orders one ticket. For a seated event it first loads the seat map and aims at one of the five frontmost free seats, as people do. If someone else got that seat first, it loads the map again and tries another, up to five times.

Every buyer has its own address, so per-address limits apply the way they do with real buyers.

The scenario fails when:

- more tickets are sold than exist, or any answer is something other than "ordered", "sold out" or, for a seat, "taken";
- tickets are left over after a rush with more buyers than tickets, or, for a seated event, any seat is still free. With one seat per order and at most one order per ticket, a seat sold twice would leave another seat free;
- response times go over their targets: p95 under 500 ms for orders, 300 ms for the event and the seat map, and 100 ms for a place in the queue.

## Run it

With the Docker Compose stack running (`docker compose up -d`), seed an event and point k6 at it. k6 runs in Docker on the stack's network, which the server trusts to name each buyer's address:

```bash
slug=$(docker compose exec -T postgres psql -U doorline -d doorline -qAt \
  -v tickets=1000 -v admit_per_minute=NULL < load/seed.sql)
docker run --rm -i --network doorline_default -e API_URL=http://server:8200 \
  -e SLUG="$slug" -e BUYERS=10000 -e TICKETS=1000 -e VUS=200 grafana/k6 run - < load/rush.js
```

For a seated event, seed it with [`load/seed-seated.sql`](../load/seed-seated.sql) instead: one section of `seats` seats, 20 to a row, sold by one ticket type. Pass the number of seats as `TICKETS`:

```bash
slug=$(docker compose exec -T postgres psql -U doorline -d doorline -qAt \
  -v seats=1000 < load/seed-seated.sql)
docker run --rm -i --network doorline_default -e API_URL=http://server:8200 \
  -e SLUG="$slug" -e BUYERS=10000 -e TICKETS=1000 -e VUS=100 grafana/k6 run - < load/rush.js
```

`admit_per_minute` turns on the waiting room for the seeded event. k6 hashes in JavaScript, so for runs through the waiting room start the server with a lighter puzzle: `QUEUE_PROOF_BITS=8 docker compose up -d server`. Browsers solve the default 16 bits in about a second (0.9 s measured in Chromium, including joining). Afterwards, delete the test data:

```sql
DELETE FROM orders WHERE event_id IN (SELECT id FROM events WHERE slug LIKE 'load-test-%');
DELETE FROM ticket_type_sections WHERE ticket_type_id IN (SELECT ticket_types.id FROM ticket_types
  JOIN events ON events.id = ticket_types.event_id WHERE events.slug LIKE 'load-test-%');
DELETE FROM organisations WHERE name = 'Load Test Promotions';
```

CI runs a small version of all three rushes on every pull request: 2,000 buyers for 200 tickets, and 2,000 buyers for 200 seats. Shared CI runners vary a lot in speed from run to run, so there the time limits are five times wider (`-e SLACK=5`). The checks that no ticket is sold twice stay exact.

## Results

Measured on 2026-12-18 on a laptop: Intel Core Ultra 9 275HX (24 cores) and 31 GB RAM. The API, PostgreSQL and Redis each ran as a single container under Docker Desktop on Windows 11, with k6 alongside on the same machine. These numbers show the shape, not a server's capacity.

### 10,000 buyers for 1,000 tickets, straight to the tickets

200 buyers at a time, no waiting room.

| | |
|---|---|
| Tickets sold | **1,000 of 1,000** (1,000 orders in the database) |
| Told "sold out" | 9,000 |
| Other answers | 0 |
| Whole rush | 15 s, 670 buyers a second |
| Order, p95 / p99 | 324 ms / 1.03 s |
| Event, p95 | 231 ms |

All 200 buyers at a time compete for the same ticket type. The type's row lock makes them take turns, which is what keeps every ticket to one buyer. That waiting shows in the order p99.

### 10,000 buyers for 1,000 tickets, through the waiting room

500 buyers at a time, 6,000 a minute let in, 8-bit puzzle.

| | |
|---|---|
| Tickets sold | **1,000 of 1,000** (1,000 orders in the database) |
| Told "sold out" | 9,000 |
| Other answers | 0 |
| Whole rush | 101 s: 99 buyers a second, the rate set |
| Time in the queue, median / p95 | 5.0 s / 5.2 s |
| Order, p95 / p99 | 275 ms / 344 ms |
| Place in the queue, p95 | 80 ms |
| Event, p95 | 125 ms |

The waiting room trades the rush for a steady flow. Orders arrive at the rate the organiser set, so their slowest answers fall from about a second to a third of one. Checking a place in the queue is one Redis script call, which keeps it fast enough for every waiting buyer to ask every few seconds.

### 10,000 buyers for 1,000 seats

100 buyers at a time, no waiting room. One section of 1,000 seats, 20 to a row; every buyer aims at the five frontmost free seats.

| | |
|---|---|
| Seats sold | **1,000 of 1,000**: 1,000 claims on 1,000 different seats in the database, and 1,000 orders |
| Lost a seat to someone faster, and tried another | 6,937 times |
| Told "sold out" | 7,992 |
| Gave up after losing five seats | 1,008 |
| Other answers | 0 |
| Whole rush | 40 s, 249 buyers a second |
| Order, p95 / p99 | 283 ms / 310 ms |
| Seat map, p95 / p99 | 213 ms / 230 ms |
| Event, p95 | 201 ms |

Aiming at the best few seats makes nearly every order a race for the same seats: on average, each seat sold was also lost by about seven buyers. Each loss costs the buyer one more seat map, so a seated rush sends many more requests than a standing one: 1.9 GB of seat maps in this run.

With 200 buyers at a time (3,000 buyers for 300 seats), the seat map reached a p95 of 340 ms and the event page 325 ms, over their 300 ms targets on this laptop. Every seat was still sold exactly once. The documented run uses 100 at a time.

## What keeps it correct

- **No ticket sold twice:** an order locks its event's ticket types (`SELECT … FOR UPDATE`) and counts confirmed orders and unexpired holds before it adds its own.
- **Holds:** a hold is a pending order with an expiry time. Once that time passes it no longer counts, with nothing having to run, and its tickets are on sale again.
- **No seat sold twice:** each seat an order takes is a row in `seat_claims`, whose primary key is the event and the seat. A second order for the same seat fails on that key and answers "taken". Claims of expired or refunded orders are cleared before a seat is claimed again.
- **Per-buyer limits:** these are checked under the same lock, so one buyer's orders sent at once are counted one after another.
- **Waiting room:** a first-come queue in Redis. One Lua script lets buyers in at the set rate, never more than have joined, and doesn't bank capacity while nobody waits.
- **Bot checks:** joining costs a small proof of work, and puzzles and orders are limited per address.

The Go tests check the same promises without k6. For example, 200 buyers order at once for 25 tickets, then five holds run out and 50 more buyers rush.
