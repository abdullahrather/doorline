import { NextRequest } from "next/server";
import { describe, expect, it } from "vitest";
import { proxy } from "./proxy";

function visit(path: string, acceptLanguage = "de-DE,de;q=0.9") {
  return proxy(new NextRequest(`http://localhost:3000${path}`, { headers: { "accept-language": acceptLanguage } }));
}

describe("proxy", () => {
  it("sends the home page to the visitor's language", () => {
    expect(visit("/")?.headers.get("location")).toBe("http://localhost:3000/de");
    expect(visit("/", "en-US")?.headers.get("location")).toBe("http://localhost:3000/en");
  });

  it("keeps the path and the token of links without a language", () => {
    expect(visit("/verify-email?token=abc_123")?.headers.get("location")).toBe(
      "http://localhost:3000/de/verify-email?token=abc_123",
    );
  });

  it("leaves pages with a language alone", () => {
    expect(visit("/en/sign-in")).toBeUndefined();
    expect(visit("/de")).toBeUndefined();
  });

  it("doesn't take a path that only starts like a language for one", () => {
    expect(visit("/dealers")?.headers.get("location")).toBe("http://localhost:3000/de/dealers");
  });
});
