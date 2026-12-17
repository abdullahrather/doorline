import { describe, expect, it } from "vitest";
import { initials } from "./styles";

describe("initials", () => {
  it("takes the first and last names' first letters", () => {
    expect(initials("Mira Okafor")).toBe("MO");
    expect(initials("  ada   de la  Cruz ")).toBe("AC");
  });

  it("uses one letter for one name", () => {
    expect(initials("Jonas")).toBe("J");
  });

  it("keeps letters outside the basic plane whole", () => {
    expect(initials("𝒜lex Öz")).toBe("𝒜Ö");
  });

  it("falls back when there is no name", () => {
    expect(initials("   ")).toBe("?");
  });
});
