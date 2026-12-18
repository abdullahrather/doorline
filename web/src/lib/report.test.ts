import { describe, expect, it } from "vitest";
import { barPath, checkInColumns, labelEvery, niceTicks, salesDays } from "./report";

describe("niceTicks", () => {
  it("steps in round numbers up to at least the largest value", () => {
    expect(niceTicks(17)).toEqual([0, 5, 10, 15, 20]);
    expect(niceTicks(100)).toEqual([0, 25, 50, 75, 100]);
    expect(niceTicks(3)).toEqual([0, 1, 2, 3]);
  });

  it("steps in whole numbers, since nobody buys a quarter of a ticket", () => {
    expect(niceTicks(1)).toEqual([0, 1]);
    expect(niceTicks(2)).toEqual([0, 1, 2]);
    expect(niceTicks(10)).toEqual([0, 3, 6, 9, 12]);
  });

  it("still draws an axis with nothing on it", () => {
    expect(niceTicks(0)).toEqual([0, 1]);
  });
});

describe("salesDays", () => {
  it("fills the days without sales between the first and the last", () => {
    const days = salesDays([
      { date: "2026-12-30", tickets: 4, revenue_minor: 4000 },
      { date: "2027-01-02", tickets: 1, revenue_minor: 1000 },
    ]);
    expect(days.map((d) => [d.date, d.tickets])).toEqual([
      ["2026-12-30", 4],
      ["2026-12-31", 0],
      ["2027-01-01", 0],
      ["2027-01-02", 1],
    ]);
  });

  it("has nothing to draw before the first sale", () => {
    expect(salesDays([])).toEqual([]);
  });
});

describe("checkInColumns", () => {
  const entrances = ["North", "South", "East", "West", "Side"].map((name, i) => ({ id: `e${i}`, name }));

  it("stacks each quarter hour's check-ins by entrance, with the quiet quarters in between", () => {
    const { series, columns } = checkInColumns({
      entrances: entrances.slice(0, 2),
      check_ins: [
        { entrance_id: "e0", at: "2027-03-01T19:00:00Z", count: 5 },
        { entrance_id: "e1", at: "2027-03-01T19:00:00Z", count: 2 },
        { entrance_id: "e1", at: "2027-03-01T19:30:00Z", count: 3 },
      ],
    });
    expect(series.map((s) => s.name)).toEqual(["North", "South"]);
    expect(columns).toEqual([
      { at: "2027-03-01T19:00:00.000Z", counts: [5, 2], total: 7 },
      { at: "2027-03-01T19:15:00.000Z", counts: [0, 0], total: 0 },
      { at: "2027-03-01T19:30:00.000Z", counts: [0, 3], total: 3 },
    ]);
  });

  it("keeps an entrance's colour when the ones before it have no check-ins", () => {
    const { series } = checkInColumns({ entrances, check_ins: [{ entrance_id: "e2", at: "2027-03-01T19:00:00Z", count: 1 }] });
    expect(series).toEqual([{ key: "e2", name: "East", color: 2 }]);
  });

  it("puts entrances past the named ones and check-ins at no entrance under Other", () => {
    const { series, columns } = checkInColumns({
      entrances,
      check_ins: [
        { entrance_id: "e4", at: "2027-03-01T19:00:00Z", count: 2 },
        { at: "2027-03-01T19:00:00Z", count: 1 },
        { entrance_id: "e0", at: "2027-03-01T19:00:00Z", count: 4 },
      ],
    });
    expect(series.map((s) => s.key)).toEqual(["e0", "other"]);
    expect(columns[0].counts).toEqual([4, 3]);
  });
});

describe("barPath", () => {
  it("rounds the top and keeps the foot square", () => {
    expect(barPath(0, 10, 20, 30)).toBe("M0,40V14Q0,10 4,10H16Q20,10 20,14V40Z");
  });

  it("draws nothing for zero and keeps a short bar's corners inside it", () => {
    expect(barPath(0, 10, 20, 0)).toBe("");
    expect(barPath(0, 38, 20, 2)).toBe("M0,40V40Q0,38 2,38H18Q20,38 20,40V40Z");
  });
});

describe("labelEvery", () => {
  it("skips labels so they fit", () => {
    expect(labelEvery(30, 600, 60)).toBe(3);
    expect(labelEvery(5, 600, 60)).toBe(1);
  });
});
