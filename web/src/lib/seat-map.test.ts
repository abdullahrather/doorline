import { describe, expect, it } from "vitest";
import { bounds, counted, layoutProblem, layoutSection, neighbour, nextKind, nextPlace, rowLabel } from "./seat-map";

describe("counted", () => {
  it("uses the singular for one only, with the language's digit grouping", () => {
    expect(counted(1, ["seat", "seats"], "en")).toBe("1 seat");
    expect(counted(0, ["seat", "seats"], "en")).toBe("0 seats");
    expect(counted(1200, ["Platz", "Plätze"], "de")).toBe("1.200 Plätze");
  });
});

describe("rowLabel", () => {
  it("counts in letters past Z, in numbers from a number, and on from anything else", () => {
    expect([0, 1, 25, 26, 27].map((n) => rowLabel("A", n))).toEqual(["A", "B", "Z", "AA", "AB"]);
    expect(rowLabel("c", 2)).toBe("E");
    expect(rowLabel("Z", 1)).toBe("AA");
    expect(rowLabel("AZ", 1)).toBe("BA");
    expect(rowLabel("1", 9)).toBe("10");
    expect(rowLabel("", 0)).toBe("A");
    expect(rowLabel("Ä", 1)).toBe("Ä2");
  });
});

describe("layoutSection", () => {
  const base = { rows: 2, perRow: 3, firstRow: "A", curve: 0, x: 100, y: 50 };

  it("draws straight rows from the front left corner, numbered from 1", () => {
    expect(layoutSection(base)).toEqual([
      { row: "A", number: "1", x: 100, y: 50, kind: "standard" },
      { row: "A", number: "2", x: 110, y: 50, kind: "standard" },
      { row: "A", number: "3", x: 120, y: 50, kind: "standard" },
      { row: "B", number: "1", x: 100, y: 62, kind: "standard" },
      { row: "B", number: "2", x: 110, y: 62, kind: "standard" },
      { row: "B", number: "3", x: 120, y: 62, kind: "standard" },
    ]);
  });

  it("brings each row's ends forward with a curve, keeping the section below its corner", () => {
    const seats = layoutSection({ ...base, perRow: 5, curve: 1 });
    const rowA = seats.filter((s) => s.row === "A").map((s) => s.y);
    expect(rowA[0]).toBe(50);
    expect(rowA[4]).toBe(50);
    expect(rowA[2]).toBe(60); // the middle sits a quarter of the row's width further back
    expect(rowA[1]).toBeGreaterThan(50);
    expect(rowA[1]).toBeLessThan(60);
    expect(Math.min(...seats.map((s) => s.y))).toBe(50);
  });

  it("puts a single seat in a row at the corner", () => {
    expect(layoutSection({ ...base, rows: 1, perRow: 1, curve: 1 })).toEqual([{ row: "A", number: "1", x: 100, y: 50, kind: "standard" }]);
  });
});

describe("layoutProblem", () => {
  const ok = { rows: 10, perRow: 20, firstRow: "A", curve: 0.5, x: 0, y: 0 };
  it("accepts what the server accepts", () => {
    expect(layoutProblem(ok)).toBeNull();
    expect(layoutProblem({ ...ok, rows: 0 })).toBe("rows");
    expect(layoutProblem({ ...ok, rows: 2.5 })).toBe("rows");
    expect(layoutProblem({ ...ok, perRow: Number.NaN })).toBe("perRow");
    expect(layoutProblem({ ...ok, rows: 100, perRow: 51 })).toBe("tooMany");
    expect(layoutProblem({ ...ok, x: -1 })).toBe("place");
    expect(layoutProblem({ ...ok, x: 9_900 })).toBe("place");
  });
});

describe("nextKind", () => {
  it("goes round standard, wheelchair space and companion seat", () => {
    expect(nextKind("standard")).toBe("wheelchair");
    expect(nextKind("wheelchair")).toBe("companion");
    expect(nextKind("companion")).toBe("standard");
  });
});

describe("bounds and nextPlace", () => {
  const seats = [
    { x: 10, y: 20 },
    { x: 50, y: 80 },
  ];
  it("takes the seats' area with room round the edge", () => {
    expect(bounds(seats)).toEqual({ x: 0, y: 10, width: 60, height: 80 });
    expect(bounds([])).toEqual({ x: 0, y: 0, width: 100, height: 60 });
  });
  it("puts a new section below the others, or at the start", () => {
    expect(nextPlace(seats)).toEqual({ x: 10, y: 116 });
    expect(nextPlace([])).toEqual({ x: 0, y: 0 });
  });
});

describe("neighbour", () => {
  // Row A has three seats; row B, drawn behind it, has two, offset to the right.
  const seats = [
    { row: "A", x: 0 },
    { row: "A", x: 10 },
    { row: "A", x: 20 },
    { row: "B", x: 14 },
    { row: "B", x: 24 },
  ];
  it("moves along a row and stops at its ends", () => {
    expect(neighbour(seats, 1, "left")).toBe(0);
    expect(neighbour(seats, 0, "left")).toBe(0);
    expect(neighbour(seats, 2, "right")).toBe(2);
  });
  it("moves to the nearest seat across in the row in front or behind", () => {
    expect(neighbour(seats, 0, "down")).toBe(3);
    expect(neighbour(seats, 2, "down")).toBe(4);
    expect(neighbour(seats, 4, "up")).toBe(2);
    expect(neighbour(seats, 1, "up")).toBe(1);
    expect(neighbour(seats, 3, "down")).toBe(3);
  });
});
