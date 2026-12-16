import { describe, expect, it } from "vitest";
import { formatPrice, fromMinor, minorDigits, toMinor } from "./money";

describe("money", () => {
  it("knows how many minor digits a currency has", () => {
    expect(minorDigits("EUR")).toBe(2);
    expect(minorDigits("JPY")).toBe(0);
    expect(minorDigits("KWD")).toBe(3);
  });

  it("reads prices with a point or a comma", () => {
    expect(toMinor("12.50", "EUR")).toBe(1250);
    expect(toMinor("12,5", "EUR")).toBe(1250);
    expect(toMinor(" 12 ", "EUR")).toBe(1200);
    expect(toMinor("0", "EUR")).toBe(0);
    expect(toMinor("3000", "JPY")).toBe(3000);
    expect(toMinor("1.250", "KWD")).toBe(1250);
  });

  it("refuses what it can't read without guessing", () => {
    expect(toMinor("1,000", "EUR")).toBeNull(); // thousands or 1 euro? Neither is assumed.
    expect(toMinor("12.5", "JPY")).toBeNull();
    expect(toMinor("-5", "EUR")).toBeNull();
    expect(toMinor("", "EUR")).toBeNull();
    expect(toMinor("12 €", "EUR")).toBeNull();
  });

  it("writes minor units back for an input", () => {
    expect(fromMinor(1250, "EUR")).toBe("12.50");
    expect(fromMinor(3000, "JPY")).toBe("3000");
  });

  it("formats the way the language does", () => {
    expect(formatPrice(1250, "EUR", "de")).toBe("12,50 €");
    expect(formatPrice(1250, "EUR", "en")).toBe("€12.50");
  });
});
