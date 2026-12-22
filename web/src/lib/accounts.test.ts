import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// The cookie jar and redirects of next/headers and next/navigation, as plain objects.
const jar = new Map<string, { value: string; options?: Record<string, unknown> }>();
vi.mock("next/headers", () => ({
  headers: async () => new Headers(),
  cookies: async () => ({
    get: (name: string) => (jar.has(name) ? { name, value: jar.get(name)!.value } : undefined),
    set: (name: string, value: string, options?: Record<string, unknown>) => jar.set(name, { value, options }),
    delete: (name: string) => jar.delete(name),
  }),
}));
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

const { deleteAccount, forgotPassword, resetPassword, signIn, signOut, signUp } = await import("./accounts");

type Call = { method: string; path: string; body: unknown; authorization: string | null };
let calls: Call[];

/** Makes the API answer with status and body, and records what was sent to it. */
function apiAnswers(status: number, body?: unknown) {
  vi.stubGlobal("fetch", async (request: Request) => {
    const text = await request.text();
    calls.push({
      method: request.method,
      path: new URL(request.url).pathname,
      body: text ? JSON.parse(text) : undefined,
      authorization: request.headers.get("authorization"),
    });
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

beforeEach(() => {
  jar.clear();
  calls = [];
});
afterEach(() => vi.unstubAllGlobals());

describe("signUp", () => {
  it("sends the page's language and shows the check-your-inbox step", async () => {
    apiAnswers(202);
    const state = await signUp({}, form({ lang: "de", name: "Mira", email: "mira@example.com", password: "long enough pw" }));
    expect(calls[0]).toMatchObject({
      method: "POST",
      path: "/auth/signup",
      body: { name: "Mira", email: "mira@example.com", password: "long enough pw", locale: "de" },
    });
    expect(state).toEqual({ done: true, values: { name: "Mira", email: "mira@example.com" } });
  });

  it("explains each refused field in the visitor's language and never sends the password back", async () => {
    apiAnswers(422, { code: "invalid", message: "…", fields: { email: "invalid", password: "too_short" } });
    const state = await signUp({}, form({ lang: "de", name: "Mira", email: "mira@", password: "short" }));
    expect(state.fields).toEqual({ email: "Das sieht nicht richtig aus.", password: "Bitte mindestens 10 Zeichen verwenden." });
    expect(state.values).toEqual({ name: "Mira", email: "mira@" });
  });

  it("shows a general error when the API can't be reached", async () => {
    vi.stubGlobal("fetch", async () => {
      throw new TypeError("fetch failed");
    });
    vi.spyOn(console, "error").mockImplementation(() => {});
    const state = await signUp({}, form({ lang: "en", name: "Mira", email: "mira@example.com", password: "long enough pw" }));
    expect(state.error).toBe("Something went wrong. Please try again.");
  });
});

describe("signIn", () => {
  it("keeps the session token in an httpOnly cookie that ends with the session, and opens the account", async () => {
    apiAnswers(200, {
      token: "session-token",
      expires_at: "2027-01-13T10:00:00Z",
      user: { id: "0193", email: "mira@example.com", name: "Mira", locale: "en", email_verified: true },
    });
    const signingIn = signIn({}, form({ lang: "en", email: "mira@example.com", password: "long enough pw" }));
    await expect(signingIn).rejects.toEqual(new Redirect("/en/account"));
    expect(calls[0].body).toMatchObject({ device_name: "Web" });
    expect(jar.get("doorline_session")).toEqual({
      value: "session-token",
      options: { httpOnly: true, secure: false, sameSite: "lax", path: "/", expires: new Date("2027-01-13T10:00:00Z") },
    });
  });

  it("goes back to the page that asked for sign-in, such as an invitation, but never off the website", async () => {
    const session = {
      token: "session-token",
      expires_at: "2027-01-13T10:00:00Z",
      user: { id: "0193", email: "mira@example.com", name: "Mira", locale: "en", email_verified: true },
    };
    apiAnswers(200, session);
    const fields = { lang: "en", email: "mira@example.com", password: "long enough pw" };
    await expect(signIn({}, form({ ...fields, next: "/de/invitation?token=abc" }))).rejects.toEqual(
      new Redirect("/de/invitation?token=abc"),
    );
    await expect(signIn({}, form({ ...fields, next: "//evil.example/en/x" }))).rejects.toEqual(new Redirect("/en/account"));
  });

  it("says when the details are wrong", async () => {
    apiAnswers(401, { code: "invalid_credentials", message: "…" });
    const state = await signIn({}, form({ lang: "en", email: "mira@example.com", password: "wrong password" }));
    expect(state).toEqual({ error: "The email address or password is wrong.", values: { email: "mira@example.com" } });
    expect(jar.size).toBe(0);
  });

  it("offers a new confirmation link when the address isn't confirmed", async () => {
    apiAnswers(403, { code: "email_not_verified", message: "…" });
    const state = await signIn({}, form({ lang: "en", email: "mira@example.com", password: "long enough pw" }));
    expect(state.unverified).toBe(true);
  });

  it("asks to wait after too many attempts", async () => {
    apiAnswers(429, { code: "rate_limited", message: "…" });
    const state = await signIn({}, form({ lang: "de", email: "mira@example.com", password: "long enough pw" }));
    expect(state.error).toBe("Zu viele Versuche. Bitte warten Sie eine Weile und versuchen Sie es dann noch einmal.");
  });
});

describe("signOut", () => {
  it("ends the session in the API, removes the cookie and goes home", async () => {
    jar.set("doorline_session", { value: "session-token" });
    apiAnswers(204);
    await expect(signOut(form({ lang: "de" }))).rejects.toEqual(new Redirect("/de"));
    expect(calls[0]).toMatchObject({ path: "/auth/logout", authorization: "Bearer session-token" });
    expect(jar.has("doorline_session")).toBe(false);
  });
});

describe("deleteAccount", () => {
  it("sends the password, forgets the session and says it is done", async () => {
    jar.set("doorline_session", { value: "session-token" });
    apiAnswers(204);
    await expect(deleteAccount({}, form({ lang: "de", password: "long enough pw" }))).rejects.toEqual(new Redirect("/de/account/deleted"));
    expect(calls[0]).toMatchObject({ path: "/me/deletion", body: { password: "long enough pw" }, authorization: "Bearer session-token" });
    expect(jar.has("doorline_session")).toBe(false);
  });

  it("keeps the session and says why when it is refused", async () => {
    jar.set("doorline_session", { value: "session-token" });
    const attempt = () => deleteAccount({}, form({ lang: "en", password: "long enough pw" }));
    apiAnswers(422, { code: "invalid", message: "…", fields: { password: "wrong" } });
    expect((await attempt()).fields?.password).toBe("This password is wrong.");
    apiAnswers(409, { code: "last_owner", message: "…" });
    expect((await attempt()).error).toMatch(/only owner/);
    apiAnswers(409, { code: "upcoming_events", message: "…" });
    expect((await attempt()).error).toMatch(/haven't ended/);
    expect(jar.has("doorline_session")).toBe(true);
  });
});

describe("password reset", () => {
  it("gives the same answer whether or not the address has an account", async () => {
    apiAnswers(202);
    expect(await forgotPassword({}, form({ lang: "en", email: "nobody@example.com" }))).toEqual({
      done: true,
      values: { email: "nobody@example.com" },
    });
  });

  it("says when the link no longer works", async () => {
    apiAnswers(400, { code: "invalid_token", message: "…" });
    const state = await resetPassword({}, form({ lang: "en", token: "used", password: "new password!" }));
    expect(state.error).toMatch(/doesn't work any more/);
  });

  it("sends the token and the new password", async () => {
    apiAnswers(204);
    expect(await resetPassword({}, form({ lang: "en", token: "abc", password: "new password!" }))).toEqual({ done: true });
    expect(calls[0]).toMatchObject({ path: "/auth/reset-password", body: { token: "abc", password: "new password!" } });
  });
});
