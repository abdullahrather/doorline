import { afterEach, describe, expect, it, vi } from "vitest";
import { publicEvent, upcomingEvents } from "./public";

let asked: string[];

function apiAnswers(status: number, body?: unknown) {
  asked = [];
  vi.stubGlobal("fetch", async (request: Request) => {
    asked.push(new URL(request.url).pathname);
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
    await expect(publicEvent("gone-abcdefgh")).resolves.toBeNull();
  });

  it("keeps the address one path segment, so it can't reach another endpoint", async () => {
    apiAnswers(404, { code: "not_found", message: "Not found." });
    await publicEvent("../../organisations");
    expect(asked).toEqual(["/public/events/..%2F..%2Forganisations"]);
  });

  it("fails loudly when the API fails", async () => {
    apiAnswers(500, { code: "internal", message: "Something went wrong." });
    await expect(publicEvent("summer-jazz-abcdefgh")).rejects.toThrow("answered 500");
  });
});

describe("upcomingEvents", () => {
  it("hands over the list", async () => {
    apiAnswers(200, [{ slug: "summer-jazz-abcdefgh" }]);
    await expect(upcomingEvents()).resolves.toEqual([{ slug: "summer-jazz-abcdefgh" }]);
    expect(asked).toEqual(["/public/events"]);
  });

  it("fails loudly when the API fails", async () => {
    apiAnswers(503);
    await expect(upcomingEvents()).rejects.toThrow("answered 503");
  });
});
