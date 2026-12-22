import { afterEach, describe, expect, it, vi } from "vitest";
import { orderByToken, publicEvent, startPayment, upcomingEvents } from "./public";

let asked: string[];

function apiAnswers(status: number, body?: unknown) {
  asked = [];
  vi.stubGlobal("fetch", async (request: Request) => {
    asked.push(request.url.slice(new URL(request.url).origin.length));
    return new Response(body === undefined ? null : JSON.stringify(body), {
      status,
      headers: { "Content-Type": "application/json" },
    });
  });
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("publicEvent", () => {
  it("is null for an address with no published event", async () => {
    apiAnswers(404, { code: "not_found", message: "Not found." });
    await expect(publicEvent("gone-abcdefgh", "en")).resolves.toBeNull();
  });

  it("keeps the address one path segment, so it can't reach another endpoint", async () => {
    apiAnswers(404, { code: "not_found", message: "Not found." });
    await publicEvent("../../organisations", "en");
    expect(asked).toEqual(["/public/events/..%2F..%2Forganisations?language=en"]);
  });

  it("fails loudly when the API fails", async () => {
    apiAnswers(500, { code: "internal", message: "Something went wrong." });
    await expect(publicEvent("summer-jazz-abcdefgh", "en")).rejects.toThrow("answered 500");
  });
});

describe("upcomingEvents", () => {
  it("hands over the list", async () => {
    apiAnswers(200, [{ slug: "summer-jazz-abcdefgh" }]);
    await expect(upcomingEvents("de")).resolves.toEqual([{ slug: "summer-jazz-abcdefgh" }]);
    expect(asked).toEqual(["/public/events?language=de"]);
  });

  it("fails loudly when the API fails", async () => {
    apiAnswers(503);
    await expect(upcomingEvents("de")).rejects.toThrow("answered 503");
  });
});

describe("orderByToken", () => {
  it("is null for a token with no order, and keeps the token one path segment", async () => {
    apiAnswers(404, { code: "not_found", message: "Not found." });
    await expect(orderByToken("a/b")).resolves.toBeNull();
    expect(asked).toEqual(["/public/orders/a%2Fb"]);
  });
});

describe("startPayment", () => {
  it("hands over Stripe's client secret", async () => {
    apiAnswers(200, { client_secret: "pi_1_secret_2" });
    await expect(startPayment("token")).resolves.toEqual({ clientSecret: "pi_1_secret_2" });
    expect(asked).toEqual(["/public/orders/token/payment"]);
  });

  it("says why there is nothing to pay", async () => {
    apiAnswers(503, { code: "payments_unavailable", message: "No payments." });
    await expect(startPayment("token")).resolves.toEqual({ unavailable: "no_payments" });
    apiAnswers(409, { code: "not_payable", message: "Not payable." });
    await expect(startPayment("token")).resolves.toEqual({ unavailable: "not_payable" });
  });
});
