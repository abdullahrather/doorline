import { describe, expect, it } from "vitest";
import { safeNext } from "./form-data";

describe("safeNext", () => {
  it("keeps a page on this website with its query", () => {
    expect(safeNext("/en/invitation?token=abc")).toBe("/en/invitation?token=abc");
    expect(safeNext("/de/dashboard")).toBe("/de/dashboard");
  });

  it("refuses anything that could leave the website", () => {
    for (const next of ["", "https://evil.example/en/x", "//evil.example/en/x", "/\\evil.example/en/x", "javascript:alert(1)", "/fr/x", "/en"]) {
      expect(safeNext(next), next).toBeNull();
    }
  });
});
