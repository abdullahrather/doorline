// A ticket rush: BUYERS buyers try to buy one ticket each for an event with TICKETS tickets, VUS at
// a time. With the event's waiting room on, each buyer solves its puzzle, queues, waits to be let
// in and orders with the pass. Every buyer has its own address (X-Forwarded-For), as in real life,
// so the server must trust the caller's network (TRUSTED_PROXIES). For a seated ticket type, each
// buyer loads the seat map and aims at one of the best few free seats, as people do, and tries
// again when someone else got it first. See docs/load-testing.md.
import crypto from 'k6/crypto';
import exec from 'k6/execution';
import http from 'k6/http';
import { sleep } from 'k6';
import { Counter, Trend } from 'k6/metrics';

const API = __ENV.API_URL || 'http://localhost:8200';
const SLUG = __ENV.SLUG;
const BUYERS = Number(__ENV.BUYERS || 10000);
const TICKETS = Number(__ENV.TICKETS || 1000);
const VUS = Number(__ENV.VUS || 200);
// SLACK widens the time limits for shared machines, such as CI runners, whose speed varies from
// run to run; the oversell checks stay exact.
const SLACK = Number(__ENV.SLACK || 1);

const sold = new Counter('tickets_sold');
const soldOut = new Counter('sold_out_answers');
const unexpected = new Counter('unexpected_answers');
const seatLost = new Counter('seat_lost');
const queueWait = new Trend('queue_wait', true);
// How many of the frontmost free seats a buyer chooses among, and how often it tries again.
const AIM = 5;
const TRIES = 5;

export const options = {
  scenarios: { rush: { executor: 'shared-iterations', vus: VUS, iterations: BUYERS, maxDuration: '15m' } },
  thresholds: {
    // Zero oversells: never more orders than tickets, and every answer one of the expected two.
    tickets_sold: [`count<=${TICKETS}`],
    unexpected_answers: ['count==0'],
    'http_req_duration{name:order}': [`p(95)<${500 * SLACK}`],
    'http_req_duration{name:event}': [`p(95)<${300 * SLACK}`],
    'http_req_duration{name:place}': [`p(95)<${100 * SLACK}`],
    'http_req_duration{name:seats}': [`p(95)<${300 * SLACK}`],
  },
  summaryTrendStats: ['avg', 'med', 'p(95)', 'p(99)', 'max'],
};

const json = { 'Content-Type': 'application/json' };

/** How many zero bits the hex digest starts with. */
function zeroBits(hex) {
  let bits = 0;
  for (const c of hex) {
    const nibble = parseInt(c, 16);
    if (nibble !== 0) return bits + Math.clz32(nibble) - 28;
    bits += 4;
  }
  return bits;
}

export function setup() {
  if (!SLUG) throw new Error('SLUG is not set: seed an event with load/seed.sql first');
}

export default function () {
  const n = exec.scenario.iterationInTest + 1;
  const headers = { ...json, 'X-Forwarded-For': `10.${(n >> 16) & 255}.${(n >> 8) & 255}.${n & 255}` };
  const event = http.get(`${API}/public/events/${SLUG}`, { headers, tags: { name: 'event' } });
  if (event.status !== 200) return unexpected.add(1, { step: 'event', status: String(event.status) });
  const ticket = event.json('ticket_types.0.id');
  const seated = event.json('ticket_types.0.seated');

  let pass;
  if (event.json('waiting_room')) {
    const c = http.post(`${API}/public/events/${SLUG}/queue/challenges`, null, { headers, tags: { name: 'challenge' } });
    if (c.status !== 201) return unexpected.add(1, { step: 'challenge', status: String(c.status) });
    const { challenge, bits } = c.json();
    let nonce = 0;
    while (zeroBits(crypto.sha256(challenge + nonce, 'hex')) < bits) nonce++;
    const joined = http.post(`${API}/public/events/${SLUG}/queue`, JSON.stringify({ challenge, nonce: String(nonce) }), {
      headers,
      tags: { name: 'join' },
    });
    if (joined.status !== 201) return unexpected.add(1, { step: 'join', status: String(joined.status) });
    pass = joined.json('token');
    const started = Date.now();
    let admitted = joined.json('admitted');
    while (!admitted) {
      sleep(1);
      const place = http.get(`${API}/public/events/${SLUG}/queue/${pass}`, { headers, tags: { name: 'place' } });
      if (place.status !== 200) return unexpected.add(1, { step: 'place', status: String(place.status) });
      admitted = place.json('admitted');
    }
    queueWait.add(Date.now() - started);
  }

  for (let attempt = 0; attempt < (seated ? TRIES : 1); attempt++) {
    let seat;
    if (seated) {
      const map = http.get(`${API}/public/events/${SLUG}/seats`, { headers, tags: { name: 'seats' } });
      if (map.status !== 200) return unexpected.add(1, { step: 'seats', status: String(map.status) });
      const free = map.json('sections.0.seats').filter((s) => s.status === 'available');
      if (free.length === 0) return soldOut.add(1);
      seat = free[Math.floor(Math.random() * Math.min(AIM, free.length))].id;
    }
    const order = http.post(
      `${API}/public/events/${SLUG}/orders`,
      JSON.stringify({
        email: `buyer${n}@load.example`,
        name: `Buyer ${n}`,
        items: [{ ticket_type_id: ticket, quantity: 1, seat_ids: seat ? [seat] : undefined }],
        queue_token: pass,
      }),
      { headers, tags: { name: 'order' }, responseCallback: http.expectedStatuses(201, 422) },
    );
    if (order.status === 201) return sold.add(1);
    if (order.status === 422 && order.json(`fields.${ticket}`) === 'not_enough') return soldOut.add(1);
    if (seat && order.status === 422 && order.json(`fields.${seat}`) === 'taken') {
      seatLost.add(1);
      continue;
    }
    return unexpected.add(1, { step: 'order', status: String(order.status) });
  }
  // A buyer who lost every seat it aimed at gives up, as a person might.
}

export function teardown() {
  // Every ticket went when there were more buyers than tickets.
  const event = http.get(`${API}/public/events/${SLUG}`);
  const status = event.json('ticket_types.0.sales_status');
  if (BUYERS > TICKETS && status !== 'sold_out') unexpected.add(1, { step: 'teardown', status });
  // And every seat: with at most TICKETS sold (the threshold above), one order per seat, a seat sold
  // twice would leave another one free.
  if (event.json('ticket_types.0.seated') && BUYERS > TICKETS) {
    const free = http.get(`${API}/public/events/${SLUG}/seats`).json('sections.0.seats').filter((s) => s.status === 'available').length;
    if (free > 0) unexpected.add(1, { step: 'teardown', status: `${free} seats free` });
  }
}
