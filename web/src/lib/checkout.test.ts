import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock("next/navigation", () => ({
  unstable_rethrow: () => {},
  redirect: (url: string) => {
    throw new Redirect(url);
  },
}));

class Redirect extends Error {
  constructor(public url: string) {
    super(`redirect to ${url}`);
  }
}

const { placeOrder } = await import("./checkout");

let sent: { path: string; body: unknown }[];

function apiAnswers(status: number, body?: unknown) {
  vi.stubGlobal("fetch", async (request: Request) => {
    sent.push({ path: new URL(request.url).pathname, body: JSON.parse(await request.text()) });
    return new Response(body === undefined ? null : JSON.stringify(body), {
      status,
      headers: { "Content-Type": "application/json" },
    });
  });
}

function form(fields: Record<string, string>) {
  const data = new FormData();
  for (const [name, value] of Object.entries(fields)) data.set(name, value);
  return data;
}

const buyer = { lang: "de", slug: "summer-jazz-abcdefgh", name: "Lena Vogt", email: "lena@example.com" };
const standing = "6f1c0a52-8a4e-4d0b-9a49-1f6a3c1b2d10";
const seated = "0c9d6b1e-2f43-4f6e-8a1a-7d1f3e9b5c22";

beforeEach(() => {
  sent = [];
  vi.unstubAllGlobals();
});

describe("placeOrder", () => {
  it("orders the chosen tickets in the buyer's language and opens the order", async () => {
    apiAnswers(201, { token: "secret/token", order: {} });
    const going = placeOrder({}, form({ ...buyer, [`quantity.${standing}`]: "2", [`quantity.${seated}`]: "0" }));
    await expect(going).rejects.toMatchObject({ url: "/de/orders/secret%2Ftoken" });
    expect(sent).toEqual([
      {
        path: "/public/events/summer-jazz-abcdefgh/orders",
        body: { name: "Lena Vogt", email: "lena@example.com", locale: "de", items: [{ ticket_type_id: standing, quantity: 2 }] },
      },
    ]);
  });

  it("sends the seats chosen for a seated ticket type", async () => {
    apiAnswers(201, { token: "t", order: {} });
    const seats = { [`quantity.${seated}`]: "2", [`seats.${seated}`]: "s-1,s-2", [`quantity.${standing}`]: "1", [`seats.${standing}`]: "" };
    await expect(placeOrder({}, form({ ...buyer, ...seats }))).rejects.toBeInstanceOf(Redirect);
    expect(sent[0].body).toMatchObject({
      items: [
        { ticket_type_id: seated, quantity: 2, seat_ids: ["s-1", "s-2"] },
        { ticket_type_id: standing, quantity: 1 },
      ],
    });
    expect((sent[0].body as { items: object[] }).items[1]).not.toHaveProperty("seat_ids");
  });

  it("says what is wrong with a chosen seat, apart from a ticket type of the same reason", async () => {
    apiAnswers(422, { code: "invalid", message: "Invalid.", fields: { "s-1": "taken", "s-2": "not_found", [standing]: "not_found", [seated]: "seats" } });
    const state = await placeOrder({}, form({ ...buyer, lang: "en", [`quantity.${seated}`]: "2", [`seats.${seated}`]: "s-1,s-2", [`quantity.${standing}`]: "1" }));
    expect(state.fields).toEqual({
      "s-1": "Someone else has just taken this seat. Choose another.",
      "s-2": "This seat isn't sold with this ticket.",
      [standing]: "This ticket isn't offered any more.",
      [seated]: "Choose a seat for each ticket.",
    });
  });

  it("sends a promo code when there is one, and says why it was refused", async () => {
    apiAnswers(422, { code: "invalid", message: "Invalid.", fields: { promo_code: "used_up" } });
    const state = await placeOrder({}, form({ ...buyer, lang: "en", promo_code: " summer-20 ", [`quantity.${standing}`]: "1" }));
    expect(sent[0].body).toMatchObject({ promo_code: "summer-20" });
    expect(state.fields).toEqual({ promo_code: "This code has been used up." });
    expect(state.values?.promo_code).toBe(" summer-20 ");
  });

  it("asks for a ticket before calling the API", async () => {
    apiAnswers(201, {});
    const state = await placeOrder({}, form({ ...buyer, [`quantity.${standing}`]: "0" }));
    expect(state.error).toBe("Wählen Sie mindestens ein Ticket.");
    expect(state.values).toEqual({ name: "Lena Vogt", email: "lena@example.com", promo_code: "" });
    expect(sent).toEqual([]);
  });

  it("names what is wrong with each ticket type", async () => {
    apiAnswers(422, { code: "invalid", message: "Invalid.", fields: { [standing]: "not_enough", email: "invalid" } });
    const state = await placeOrder({}, form({ ...buyer, lang: "en", [`quantity.${standing}`]: "5" }));
    expect(state.fields).toEqual({ [standing]: "There aren't that many left.", email: "This doesn't look right." });
  });

  it("says when a buyer would have more than one person may", async () => {
    apiAnswers(422, { code: "invalid", message: "Invalid.", fields: { [standing]: "buyer_limit" } });
    const state = await placeOrder({}, form({ ...buyer, lang: "en", [`quantity.${standing}`]: "2" }));
    expect(state.fields).toEqual({
      [standing]: "That's more than one person can have, with the tickets already ordered with this email address.",
    });
  });

  it("sends the waiting room's token, and says when the buyer's turn has run out", async () => {
    apiAnswers(403, { code: "waiting_room", message: "Join the waiting room first." });
    const state = await placeOrder({}, form({ ...buyer, lang: "en", queue_token: "tok", [`quantity.${standing}`]: "1" }));
    expect(sent[0].body).toMatchObject({ queue_token: "tok" });
    expect(state).toMatchObject({ error: "Your turn has run out. Join the queue again.", queueOver: true });
  });

  it("says when the event is gone or the buyer orders too often", async () => {
    apiAnswers(404, { code: "not_found", message: "Not found." });
    expect((await placeOrder({}, form({ ...buyer, lang: "en", [`quantity.${standing}`]: "1" }))).error).toBe(
      "This event isn't on sale any more.",
    );
    apiAnswers(429, { code: "rate_limited", message: "Too many." });
    expect((await placeOrder({}, form({ ...buyer, lang: "en", [`quantity.${standing}`]: "1" }))).error).toBe(
      "Too many attempts. Please wait a while and try again.",
    );
  });
});
