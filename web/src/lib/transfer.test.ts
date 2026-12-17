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

const { sendTicket } = await import("./transfer");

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

const ticket = "6f1c0a52-8a4e-4d0b-9a49-1f6a3c1b2d10";
const bea = { lang: "en", token: "order/token", name: "Bea Kraus", email: "bea@example.com", locale: "de" };

beforeEach(() => {
  sent = [];
  vi.unstubAllGlobals();
});

describe("sendTicket", () => {
  it("sends an order's ticket in the recipient's language and goes back to the order", async () => {
    apiAnswers(200, {});
    await expect(sendTicket({}, form({ ...bea, ticket }))).rejects.toMatchObject({ url: "/en/orders/order%2Ftoken" });
    expect(sent).toEqual([
      { path: `/public/orders/order%2Ftoken/tickets/${ticket}/transfer`, body: { name: "Bea Kraus", email: "bea@example.com", locale: "de" } },
    ]);
  });

  it("sends a held ticket on, whose link then stops working", async () => {
    apiAnswers(204);
    await expect(sendTicket({}, form({ ...bea, token: "held", locale: "" }))).rejects.toMatchObject({ url: "/en/tickets/sent" });
    expect(sent).toEqual([{ path: "/public/tickets/held/transfer", body: { name: "Bea Kraus", email: "bea@example.com", locale: "en" } }]);
  });

  it("says why a ticket can't be sent, and keeps what was typed", async () => {
    apiAnswers(409, { code: "not_transferable", message: "No." });
    const state = await sendTicket({}, form({ ...bea, ticket, lang: "de" }));
    expect(state.error).toMatch(/lässt sich nicht mehr weitergeben/);
    expect(state.values).toEqual({ name: "Bea Kraus", email: "bea@example.com", locale: "de" });

    apiAnswers(404, { code: "not_found", message: "Not found." });
    expect((await sendTicket({}, form({ ...bea, ticket }))).error).toBe("This ticket link doesn't work any more.");
    apiAnswers(429, { code: "rate_limited", message: "Too many." });
    expect((await sendTicket({}, form({ ...bea, ticket }))).error).toBe("Too many attempts. Please wait a while and try again.");
  });

  it("names each field that is wrong", async () => {
    apiAnswers(422, { code: "invalid", message: "Invalid.", fields: { email: "invalid", name: "required" } });
    const state = await sendTicket({}, form({ ...bea, ticket }));
    expect(state.fields).toEqual({ email: "This doesn't look right.", name: "Fill this in." });
  });
});
