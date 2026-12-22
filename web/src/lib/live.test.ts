import { afterEach, describe, expect, it, vi } from "vitest";

let token: string | undefined = "session-token";
vi.mock("./session", () => ({ sessionToken: async () => token }));
let visitor: string | undefined;
vi.mock("./api/client", () => ({ visitorAddress: async () => visitor }));

const { eventAnswer, exportFile, liveReport, salesAnswer } = await import("./live");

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

describe("eventAnswer", () => {
  it("asks without a session, for the visitor who is asking", async () => {
    token = undefined;
    visitor = "203.0.113.7";
    const fetch = vi.fn(async () => new Response("event: done\ndata: {}\n\n"));
    vi.stubGlobal("fetch", fetch);
    const answer = await eventAnswer("jazz/x", "de", '{"turns":[]}', new AbortController().signal);
    const [url, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("http://localhost:8200/public/events/jazz%2Fx/questions?language=de");
    expect(init).toMatchObject({ method: "POST", body: '{"turns":[]}' });
    expect(new Headers(init.headers).get("X-Forwarded-For")).toBe("203.0.113.7");
    expect(new Headers(init.headers).has("Authorization")).toBe(false);
    expect(await answer.text()).toBe("event: done\ndata: {}\n\n");
  });
});

describe("salesAnswer", () => {
  it("posts the question with the session as its bearer and streams the answer", async () => {
    const fetch = vi.fn(async () => new Response("event: done\ndata: {}\n\n"));
    vi.stubGlobal("fetch", fetch);
    const answer = await salesAnswer("o/x", '{"turns":[]}', new AbortController().signal);
    const [url, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("http://localhost:8200/organisations/o%2Fx/questions");
    expect(init).toMatchObject({ method: "POST", body: '{"turns":[]}' });
    expect(new Headers(init.headers).get("Authorization")).toBe("Bearer session-token");
    expect(answer.headers.get("Cache-Control")).toContain("no-transform");
    expect(await answer.text()).toBe("event: done\ndata: {}\n\n");
  });
});

describe("exportFile", () => {
  it("hands on the API's file under its name, never cached", async () => {
    const fetch = vi.fn(
      async () =>
        new Response("\uFEFForder_id\n", {
          headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": 'attachment; filename="jazz-orders.csv"' },
        }),
    );
    vi.stubGlobal("fetch", fetch);
    const answer = await exportFile("o", "e", "orders.csv", new AbortController().signal);
    const [url, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("http://localhost:8200/organisations/o/events/e/exports/orders.csv");
    expect(new Headers(init.headers).get("Authorization")).toBe("Bearer session-token");
    expect(answer.headers.get("Content-Disposition")).toBe('attachment; filename="jazz-orders.csv"');
    expect(answer.headers.get("Cache-Control")).toBe("private, no-store");
    // The byte order mark, which spreadsheet apps read as UTF-8, arrives as it left.
    expect([...new Uint8Array(await answer.arrayBuffer()).slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
  });

  it("answers 401 without a session", async () => {
    token = undefined;
    vi.stubGlobal("fetch", vi.fn());
    expect((await exportFile("o", "e", "attendees.csv", new AbortController().signal)).status).toBe(401);
  });
});
