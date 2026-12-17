import { describe, expect, it } from "vitest";
import { formatRate, fromPpm, taxKind, taxLabel, taxOn, toPpm } from "./tax";
import de from "@/i18n/de";
import en from "@/i18n/en";

describe("taxOn", () => {
  it("works out the tax like the server, rounding half up", () => {
    expect(taxOn(5000, 70_000, true)).toBe(327);
    expect(taxOn(1190, 190_000, true)).toBe(190);
    expect(taxOn(2000, 88_750, false)).toBe(178);
    expect(taxOn(2000, 88_750, true)).toBe(163);
    expect(taxOn(9999, 0, true)).toBe(0);
  });
});

describe("percentages", () => {
  it("reads a percentage with a point or a comma, empty as none", () => {
    expect(toPpm("7")).toBe(70_000);
    expect(toPpm("8.875")).toBe(88_750);
    expect(toPpm("8,875")).toBe(88_750);
    expect(toPpm(" ")).toBe(0);
    expect(toPpm("19%")).toBeNull();
    expect(toPpm("1.23456")).toBeNull();
    expect(toPpm("-5")).toBeNull();
  });

  it("writes it back for an input and for reading", () => {
    expect(fromPpm(88_750)).toBe("8.875");
    expect(fromPpm(70_000)).toBe("7");
    expect(formatRate(88_750, "en")).toBe("8.875%");
    expect(formatRate(70_000, "de")).toBe("7\u00a0%");
  });
});

describe("taxKind", () => {
  it("names the tax as each country does", () => {
    expect(taxKind("DE")).toBe("vat");
    expect(taxKind("US")).toBe("sales");
    expect(taxKind("CA")).toBe("tax");
    expect(taxKind("AU")).toBe("gst");
  });
});

describe("taxLabel", () => {
  it("names the tax with its rate in the visitor's language", () => {
    expect(taxLabel(en.tax, "US", 88_750, "en")).toBe("Sales tax (8.875%)");
    expect(taxLabel(en.tax, "DE", 70_000, "en")).toBe("VAT (7%)");
    expect(taxLabel(de.tax, "DE", 190_000, "de")).toBe("MwSt. (19\u00a0%)");
  });
});
