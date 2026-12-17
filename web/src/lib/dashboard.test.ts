import { describe, expect, it, vi } from "vitest";

vi.mock("next/headers", () => ({
  headers: async () => new Headers(), cookies: async () => ({ get: () => undefined }) }));
vi.mock("next/navigation", () => ({
  unstable_rethrow: () => {},
  notFound: () => {
    throw new Error("not found");
  },
  redirect: (url: string) => {
    throw new Error(`redirect to ${url}`);
  },
}));

const { dataOf } = await import("./dashboard");

const answer = (status: number, data?: unknown) => ({ data, response: new Response(null, { status }) });

describe("dataOf", () => {
  it("treats an ID the API can't read as not found, not as a crash", async () => {
    await expect(dataOf("en", "/en/dashboard/x", answer(422))).rejects.toThrow("not found");
    await expect(dataOf("en", "/en/dashboard/x", answer(404))).rejects.toThrow("not found");
  });

  it("signs in again when the session ended, and comes back", async () => {
    await expect(dataOf("de", "/de/dashboard/x", answer(401))).rejects.toThrow("redirect to /de/sign-in?next=%2Fde%2Fdashboard%2Fx");
  });

  it("hands over the data", async () => {
    await expect(dataOf("en", "/en/dashboard", answer(200, [{ id: "o" }]))).resolves.toEqual([{ id: "o" }]);
  });
});
