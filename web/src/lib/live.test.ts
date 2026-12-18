import { afterEach, describe, expect, it, vi } from "vitest";

let token: string | undefined = "session-token";
vi.mock("./session", () => ({ sessionToken: async () => token }));

const { liveReport } = await import("./live");

afterEach(() => {
  vi.unstubAllGlobals();
  token = "session-token";
});

describe("liveReport", () => {
  it("passes the API's stream through with the session as its bearer", async () => {
    const fetch = vi.fn(async () => new Response("event: report\ndata: {}\n\n", { headers: { "Content-Type": "text/event-stream" } }));
    vi.stubGlobal("fetch", fetch);
    const answer = await liveReport("org/../x", "ev", new AbortController().signal);
    const [url, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("http://localhost:8200/organisations/org%2F..%2Fx/events/ev/live");
    expect(new Headers(init.headers).get("Authorization")).toBe("Bearer session-token");
    expect(answer.status).toBe(200);
    expect(answer.headers.get("Content-Type")).toContain("text/event-stream");
    expect(answer.headers.get("Cache-Control")).toContain("no-transform");
    expect(await answer.text()).toBe("event: report\ndata: {}\n\n");
  });

  it("answers 401 without asking the API when there is no session", async () => {
    token = undefined;
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    expect((await liveReport("o", "e", new AbortController().signal)).status).toBe(401);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("hands on a refusal as its status, without the API's body", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response('{"title":"not found"}', { status: 404 })));
    const answer = await liveReport("o", "e", new AbortController().signal);
    expect(answer.status).toBe(404);
    expect(await answer.text()).toBe("");
  });

  it("answers 502 when the API can't be reached", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Promise.reject(new TypeError("fetch failed"))));
    expect((await liveReport("o", "e", new AbortController().signal)).status).toBe(502);
  });
});
