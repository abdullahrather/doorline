import { describe, expect, it } from "vitest";
import { isTimeZone, utcToZoned, zonedToUtc } from "./zoned-time";

describe("zonedToUtc", () => {
  it("uses the offset in force on that date", () => {
    expect(zonedToUtc("2027-01-15T19:30", "Europe/Berlin")).toBe("2027-01-15T18:30:00.000Z");
    expect(zonedToUtc("2027-07-15T19:30", "Europe/Berlin")).toBe("2027-07-15T17:30:00.000Z");
    expect(zonedToUtc("2027-07-15T19:30", "America/New_York")).toBe("2027-07-15T23:30:00.000Z");
    expect(zonedToUtc("2027-07-15T19:30", "Asia/Kolkata")).toBe("2027-07-15T14:00:00.000Z");
  });

  it("gets the hours around a clock change right", () => {
    // Berlin goes from 02:00 to 03:00 on 28 March 2027 and back from 03:00 to 02:00 on 31 October.
    expect(zonedToUtc("2027-03-28T01:30", "Europe/Berlin")).toBe("2027-03-28T00:30:00.000Z");
    expect(zonedToUtc("2027-03-28T03:30", "Europe/Berlin")).toBe("2027-03-28T01:30:00.000Z");
    expect(zonedToUtc("2027-03-28T02:30", "Europe/Berlin")).toBe("2027-03-28T01:30:00.000Z");
    expect(zonedToUtc("2027-10-31T03:30", "Europe/Berlin")).toBe("2027-10-31T02:30:00.000Z");
  });

  it("refuses text that isn't a date and time", () => {
    expect(zonedToUtc("", "Europe/Berlin")).toBeNull();
    // Date.parse would roll these over to March instead of refusing them.
    expect(zonedToUtc("2027-02-30T10:00", "Europe/Berlin")).toBeNull();
    expect(zonedToUtc("2027-02-31T10:00", "Europe/Berlin")).toBeNull();
    expect(zonedToUtc("2027-02-28T10:00", "Europe/Berlin")).toBe("2027-02-28T09:00:00.000Z");
    expect(zonedToUtc("tomorrow", "Europe/Berlin")).toBeNull();
  });
});

describe("utcToZoned", () => {
  it("is the inverse of zonedToUtc", () => {
    for (const zone of ["Europe/Berlin", "America/New_York", "Asia/Kolkata", "Pacific/Auckland"]) {
      expect(utcToZoned(zonedToUtc("2027-07-15T19:30", zone)!, zone)).toBe("2027-07-15T19:30");
    }
  });

  it("writes midnight as 00, not 24", () => {
    expect(utcToZoned("2027-01-14T23:00:00Z", "Europe/Berlin")).toBe("2027-01-15T00:00");
  });
});

describe("isTimeZone", () => {
  it("knows IANA names", () => {
    expect(isTimeZone("Europe/Berlin")).toBe(true);
    expect(isTimeZone("Mars/Olympus")).toBe(false);
    expect(isTimeZone("")).toBe(false);
  });
});
