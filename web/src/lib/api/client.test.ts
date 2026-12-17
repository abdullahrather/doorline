import { afterEach, describe, expect, it, vi } from "vitest";

let incoming: Headers | Error;
vi.mock("next/headers", () => ({
  headers: async () => {
    if (incoming instanceof Error) throw incoming;
    return incoming;
  },
}));

const { api } = await import("./client");

let sent: Headers[];

function apiAnswers() {
  sent = [];
  vi.stubGlobal("fetch", async (request: Request) => {
    sent.push(request.headers);
    return new Response("[]", { status: 200, headers: { "Content-Type": "application/json" } });
  });
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("api", () => {
  it("names the visitor it asks for, so the API's limits count visitors and not the website", async () => {
    incoming = new Headers({ "x-forwarded-for": "203.0.113.7" });
    apiAnswers();
    await api.GET("/public/events");
    expect(sent[0].get("x-forwarded-for")).toBe("203.0.113.7");
  });

  it("asks without a name outside a visitor's request", async () => {
    incoming = new Error("headers() was called outside a request scope");
    apiAnswers();
    await api.GET("/public/events");
    expect(sent[0].get("x-forwarded-for")).toBeNull();
  });
});
