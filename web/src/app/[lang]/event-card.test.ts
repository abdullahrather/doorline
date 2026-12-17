import { describe, expect, it } from "vitest";
import en from "@/i18n/en";
import { posterGlow, priceFrom } from "./event-card";

describe("posterGlow", () => {
  it("places an event's glows the same way every time, inside the poster", () => {
    expect(posterGlow("summer-jazz-abcdefgh")).toEqual(posterGlow("summer-jazz-abcdefgh"));
    for (const slug of ["a", "summer-jazz-abcdefgh", "paper-moons-live-i7ztyuuv", "x".repeat(200)]) {
      const { x, y } = posterGlow(slug);
      expect(x).toBeGreaterThanOrEqual(15);
      expect(x).toBeLessThan(85);
      expect(y).toBeGreaterThanOrEqual(10);
      expect(y).toBeLessThan(70);
    }
  });

  it("varies between events", () => {
    expect(posterGlow("paper-moons-live-i7ztyuuv")).not.toEqual(posterGlow("night-market-jazz-q2k8m4zp"));
  });
});

describe("priceFrom", () => {
  it("says free when a ticket costs nothing", () => {
    expect(priceFrom(en, "en", 0, "EUR")).toBe("Free");
  });

  it("shows the lowest price in the event's currency", () => {
    expect(priceFrom(en, "en", 1800, "EUR")).toBe("From €18.00");
    expect(priceFrom(en, "en", 3000, "JPY")).toBe("From ¥3,000");
  });
});
