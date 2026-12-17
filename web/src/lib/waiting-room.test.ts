import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/headers", () => ({ headers: async () => new Headers() }));

const { checkPlace, joinQueue, startQueue } = await import("./waiting-room");

let sent: { method: string; path: string; body: unknown }[];

function apiAnswers(status: number, body?: unknown) {
  vi.stubGlobal("fetch", async (request: Request) => {
    const text = await request.text();
    sent.push({ method: request.method, path: new URL(request.url).pathname, body: text ? JSON.parse(text) : undefined });
    return new Response(body === undefined ? null : JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
  });
}

const slug = "summer-jazz-abcdefgh";

beforeEach(() => {
  sent = [];
});

describe("startQueue", () => {
  it("hands over the puzzle", async () => {
    apiAnswers(201, { challenge: "Kq3V", bits: 16 });
    expect(await startQueue(slug)).toEqual({ challenge: "Kq3V", bits: 16 });
    expect(sent).toEqual([{ method: "POST", path: `/public/events/${slug}/queue/challenges`, body: undefined }]);
  });

  it("says when the network tries too often, the room is gone, or the API is down", async () => {
    apiAnswers(429, { code: "rate_limited", message: "…" });
    expect(await startQueue(slug)).toEqual({ problem: "busy" });
    apiAnswers(409, { code: "no_waiting_room", message: "…" });
    expect(await startQueue(slug)).toEqual({ problem: "closed" });
    vi.stubGlobal("fetch", async () => {
      throw new TypeError("fetch failed");
    });
    expect(await startQueue(slug)).toEqual({ problem: "offline" });
  });
});

describe("joinQueue", () => {
  it("sends the solved puzzle and gives back the token and place", async () => {
    apiAnswers(201, { token: "tok", admitted: false, ahead: 41, wait_seconds: 84 });
    expect(await joinQueue(slug, "Kq3V", "1234")).toEqual({ token: "tok", admitted: false, ahead: 41, wait_seconds: 84 });
    expect(sent[0]).toEqual({ method: "POST", path: `/public/events/${slug}/queue`, body: { challenge: "Kq3V", nonce: "1234" } });
  });

  it("asks for a new puzzle when this one wasn't taken", async () => {
    apiAnswers(422, { code: "invalid", message: "…", fields: { nonce: "invalid" } });
    expect(await joinQueue(slug, "Kq3V", "1")).toEqual({ problem: "invalid" });
  });
});

describe("checkPlace", () => {
  it("follows the buyer's place, and says when it has run out or the room is gone", async () => {
    apiAnswers(200, { admitted: true, ahead: 0, wait_seconds: 0 });
    expect(await checkPlace(slug, "tok/en")).toEqual({ admitted: true, ahead: 0, wait_seconds: 0 });
    expect(sent[0].path).toBe(`/public/events/${slug}/queue/tok%2Fen`);
    apiAnswers(404, { code: "not_found", message: "…" });
    expect(await checkPlace(slug, "tok")).toEqual({ problem: "over" });
    apiAnswers(409, { code: "no_waiting_room", message: "…" });
    expect(await checkPlace(slug, "tok")).toEqual({ problem: "closed" });
  });
});
