import { mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

/** What the seed made, for the tests: where things are and the tokens that open them. */
export type Seeded = {
  organisation: string;
  venue: string;
  event: string;
  slug: string;
  /** A ticket type with one ticket. */
  lastFew: string;
  /** The slug of an event with a waiting room. */
  rush: string;
  paidOrder: string;
  freeOrder: string;
  heldTicket: string;
};

export const seededFile = "e2e/.state/seeded.json";
export const signedInFile = "e2e/.state/signed-in.json";

const api = process.env.API_URL ?? "http://localhost:8200";
const web = process.env.WEB_URL ?? "http://localhost:3000";
const mailpit = process.env.MAILPIT_URL ?? "http://localhost:8026";

export async function call<T = Record<string, unknown>>(method: string, path: string, body?: unknown, token?: string): Promise<T> {
  const response = await fetch(api + path, {
    method,
    headers: { "Content-Type": "application/json", ...(token && { Authorization: `Bearer ${token}` }) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  if (!response.ok) throw new Error(`${method} ${path}: ${response.status} ${text}`);
  return (text ? JSON.parse(text) : {}) as T;
}

/** The token in the newest email to address whose link goes to path, waiting for it to arrive. */
export async function tokenFromMail(address: string, path: string): Promise<string> {
  for (let i = 0; i < 50; i++) {
    const search = await (await fetch(`${mailpit}/api/v1/search?query=${encodeURIComponent(`to:${address}`)}`)).json();
    for (const m of search.messages ?? []) {
      const message = await (await fetch(`${mailpit}/api/v1/message/${m.ID}`)).json();
      const link = String(message.Text).match(new RegExp(`${path}[^\\s]*`));
      if (link) {
        const url = new URL(link[0], web);
        return url.searchParams.get("token") ?? decodeURIComponent(url.pathname.split("/").pop()!);
      }
    }
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  throw new Error(`no email to ${address} with a ${path} link`);
}

/**
 * Makes one of everything the pages show, through the API as people would: an organiser with an
 * organisation, a venue with a seat map, a published event with standing, seated and paid tickets,
 * a confirmed order with one ticket sent on, a second one from the same mailbox, an order waiting for payment, and an
 * event with a waiting room. The fictional names
 * keep it apart from other data; each run makes its own.
 */
export default async function seed() {
  const run = Date.now().toString(36);
  const email = `a11y-${run}@example.com`;
  const password = "accessible pass phrase";
  await call("POST", "/auth/signup", { email, password, name: "Mira Kowalski", locale: "en" });
  await call("POST", "/auth/verify-email", { token: await tokenFromMail(email, "/verify-email") });
  const { token } = await call<{ token: string }>("POST", "/auth/login", { email, password });

  const organisation = (await call<{ id: string }>("POST", "/organisations", { name: `Lantern Nights ${run}` }, token)).id;
  const base = `/organisations/${organisation}`;
  const venue = (await call<{ id: string }>("POST", `${base}/venues`, { name: "The Lantern Room", address: "48 Canal Street", city: "Manchester", country: "GB" }, token)).id;
  const seats = ["A", "B", "C"].flatMap((row, r) =>
    Array.from({ length: 10 }, (_, n) => ({ row, number: String(n + 1), x: n * 10, y: r * 12, kind: row === "C" && n === 0 ? "wheelchair" : "standard" })),
  );
  const section = await call<{ id: string; seats: { id: string }[] }>("POST", `${base}/venues/${venue}/sections`, { name: "Stalls", seats }, token);

  const starts = new Date(Date.now() + 30 * 24 * 3600 * 1000);
  starts.setUTCHours(19, 30, 0, 0);
  const ends = new Date(starts.getTime() + 3 * 3600 * 1000);
  const created = await call<{ id: string; slug: string }>(
    "POST",
    `${base}/events`,
    { venue_id: venue, name: "Paper Moons – Live", description: "The Paper Moons play their new album in full.", starts_at: starts, ends_at: ends, time_zone: "Europe/London", currency: "GBP" },
    token,
  );
  const event = `${base}/events/${created.id}`;
  const type = (body: object) => call<{ id: string }>("POST", `${event}/ticket-types`, body, token);
  const standing = (await type({ name: "Standing", price_minor: 0, quantity: 100, max_per_order: 4 })).id;
  const seated = (await type({ name: "Stalls seat", price_minor: 0, quantity: 30, max_per_order: 4, section_ids: [section.id] })).id;
  const balcony = (await type({ name: "Balcony", price_minor: 3500, quantity: 50, max_per_order: 4 })).id;
  // One ticket, which the motion check sells while a buyer is choosing it.
  const lastFew = (await type({ name: "Last few", price_minor: 0, quantity: 1, max_per_order: 1 })).id;
  await call("POST", `${event}/entrances`, { name: "Main gate", ticket_type_ids: [] }, token);
  await call("POST", `${event}/publish`, undefined, token);

  const order = (items: object[], name: string, address: string) =>
    call<{ token: string; order: { tickets: { id: string }[] } }>("POST", `/public/events/${created.slug}/orders`, { name, email: address, locale: "en", items });
  const free = await order(
    [
      { ticket_type_id: standing, quantity: 1 },
      { ticket_type_id: seated, quantity: 1, seat_ids: [section.seats[4].id] },
    ],
    "Ada Lindqvist",
    `buyer-${run}@example.com`,
  );
  const paid = await order([{ ticket_type_id: balcony, quantity: 2 }], "Ben Okafor", `payer-${run}@example.com`);
  // The first buyer again, with an address that reaches the same mailbox: an order worth a look.
  await order([{ ticket_type_id: standing, quantity: 1 }], "Ada Lindqvist", `buyer-${run}+again@example.com`);
  const holder = `holder-${run}@example.com`;
  await call("POST", `/public/orders/${encodeURIComponent(free.token)}/tickets/${free.order.tickets[0].id}/transfer`, { name: "Cleo Martin", email: holder, locale: "en" });

  const rush = await call<{ id: string; slug: string }>(
    "POST",
    `${base}/events`,
    { venue_id: venue, name: "Harbour Rush", starts_at: starts, ends_at: ends, time_zone: "Europe/London", currency: "GBP", admit_per_minute: 6000 },
    token,
  );
  await call("POST", `${base}/events/${rush.id}/ticket-types`, { name: "Standing", price_minor: 0, quantity: 100, max_per_order: 4 }, token);
  await call("POST", `${base}/events/${rush.id}/publish`, undefined, token);

  const seeded: Seeded = {
    organisation,
    venue,
    event: created.id,
    slug: created.slug,
    lastFew,
    rush: rush.slug,
    paidOrder: paid.token,
    freeOrder: free.token,
    heldTicket: await tokenFromMail(holder, "/tickets/"),
  };
  mkdirSync(dirname(seededFile), { recursive: true });
  writeFileSync(seededFile, JSON.stringify(seeded));
  const { hostname } = new URL(web);
  writeFileSync(
    signedInFile,
    JSON.stringify({ cookies: [{ name: "doorline_session", value: token, domain: hostname, path: "/", expires: -1, httpOnly: true, secure: false, sameSite: "Lax" }], origins: [] }),
  );
}
