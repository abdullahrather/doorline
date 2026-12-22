import { describe, expect, it } from "vitest";
import { calendarParts, listLink, listQuery } from "./ui";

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

describe("searchable lists", () => {
  const id = "01a29f4a-f69a-7fce-a669-cc379c4d0bbf";

  it("keeps the search on the next page and leaves out what is empty", () => {
    expect(listLink("/orders", "Ada & Co", id)).toBe(`/orders?q=Ada+%26+Co&after=${id}`);
    expect(listLink("/orders", "")).toBe("/orders");
  });

  it("reads the search and the cursor, and ignores a cursor that is none", () => {
    expect(listQuery({ q: " ada ", after: id })).toEqual({ q: "ada", after: id });
    expect(listQuery({ q: ["a", "b"], after: "nonsense" })).toEqual({ q: "", after: undefined });
  });
});
