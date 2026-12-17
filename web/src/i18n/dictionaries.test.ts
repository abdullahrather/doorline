import { describe, expect, it } from "vitest";
import de from "./de";
import en from "./en";

describe("the refunded order's text", () => {
  // A refunded order is either one an organiser refunded in full, whose tickets were cancelled, or a
  // late payment that went back because the tickets were gone, which never had any.
  it("is true for organiser refunds and late payments alike", () => {
    expect(en.order.refunded.intro).toBe("All of your payment was sent back, so this order has no tickets.");
    expect(de.order.refunded.intro).toBe("Ihre Zahlung wurde vollständig erstattet, daher hat diese Bestellung keine Tickets.");
    for (const text of [en.order.refunded.intro, de.order.refunded.intro]) expect(text).not.toMatch(/cancel|storniert/i);
  });
});
