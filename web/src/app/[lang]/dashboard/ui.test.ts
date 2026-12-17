import { describe, expect, it } from "vitest";
import { calendarParts, orderLimit, orderTotals } from "./ui";

describe("calendarParts", () => {
  it("shows the day as the venue's clocks show it", () => {
    // 23:30 UTC on 31 January is already 1 February in Berlin.
    expect(calendarParts("2027-01-31T23:30:00Z", "Europe/Berlin", "en")).toEqual({ month: "Feb", day: "1" });
    expect(calendarParts("2027-01-31T23:30:00Z", "America/New_York", "en")).toEqual({ month: "Jan", day: "31" });
  });

  it("names the month in the visitor's language without the abbreviation's dot", () => {
    expect(calendarParts("2027-03-12T17:00:00Z", "Europe/Berlin", "de")).toEqual({ month: "März", day: "12" });
    expect(calendarParts("2027-02-05T19:30:00Z", "Europe/London", "de")).toEqual({ month: "Feb", day: "5" });
  });
});

describe("orderTotals", () => {
  const order = (status: string, total: number, refunded: number, quantity: number) => ({
    status,
    total_minor: total,
    refunded_minor: refunded,
    items: [{ quantity }],
  });

  it("counts confirmed tickets, revenue after refunds and what went back", () => {
    expect(orderTotals([order("confirmed", 2400, 0, 2), order("confirmed", 2900, 1000, 1), order("refunded", 3600, 3600, 3)])).toEqual({
      sold: 3,
      revenue: 4300,
      refunded: 4600,
      partial: false,
    });
  });

  it("says when the list stopped at the API's limit, so the totals are only of the newest orders", () => {
    const many = Array.from({ length: orderLimit }, () => order("confirmed", 100, 0, 1));
    expect(orderTotals(many).partial).toBe(true);
    expect(orderTotals(many.slice(1)).partial).toBe(false);
  });
});
