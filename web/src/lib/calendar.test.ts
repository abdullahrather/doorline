import { describe, expect, it } from "vitest";
import { icsFile } from "./calendar";

const event = {
  uid: "0198-abc@doorline",
  start: "2026-07-01T19:00:00+02:00",
  end: "2026-07-01T22:00:00+02:00",
  summary: "Summer Jazz",
};
const now = new Date("2026-06-01T08:30:15.123Z");

describe("icsFile", () => {
  it("writes one event in UTC with CRLF line ends", () => {
    expect(icsFile(event, now)).toBe(
      [
        "BEGIN:VCALENDAR",
        "VERSION:2.0",
        "PRODID:-//Doorline//Tickets//EN",
        "CALSCALE:GREGORIAN",
        "METHOD:PUBLISH",
        "BEGIN:VEVENT",
        "UID:0198-abc@doorline",
        "DTSTAMP:20260601T083015Z",
        "DTSTART:20260701T170000Z",
        "DTEND:20260701T200000Z",
        "SUMMARY:Summer Jazz",
        "END:VEVENT",
        "END:VCALENDAR",
        "",
      ].join("\r\n"),
    );
  });

  it("escapes commas, semicolons, backslashes and line breaks", () => {
    const file = icsFile({ ...event, location: "Harbour Hall, Kai 1; Hamburg", description: "2 × Standing\nC:\\door" }, now);
    expect(file).toContain("LOCATION:Harbour Hall\\, Kai 1\\; Hamburg\r\n");
    expect(file).toContain("DESCRIPTION:2 × Standing\\nC:\\\\door\r\n");
  });

  it("folds long lines at 75 bytes without splitting a character", () => {
    const file = icsFile({ ...event, summary: "Ä".repeat(60) }, now);
    const lines = file.split("\r\n");
    const start = lines.findIndex((l) => l.startsWith("SUMMARY:"));
    const folded = [lines[start], ...lines.slice(start + 1).filter((l, i, all) => all.slice(0, i + 1).every((p) => p.startsWith(" ")))];
    for (const line of folded) expect(new TextEncoder().encode(line).length).toBeLessThanOrEqual(75);
    expect(folded.length).toBeGreaterThan(1);
    expect(folded.map((l, i) => (i === 0 ? l : l.slice(1))).join("")).toBe("SUMMARY:" + "Ä".repeat(60));
  });
});
