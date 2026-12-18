/** Seat maps: drawing a section of seats, and finding one's way around a drawn one. */

export type SeatKind = "standard" | "wheelchair" | "companion";
export type SeatDraft = { row: string; number: string; x: number; y: number; kind: SeatKind };

/** Map units between seats in a row, and between rows. */
export const seatPitch = 10;
export const rowPitch = 12;
/** The server's limits. */
export const maxPlace = 10_000;
export const maxSectionSeats = 5_000;

export type Layout = {
  rows: number;
  perRow: number;
  /** The first row's label, such as A, or 1 to number rows. */
  firstRow: string;
  /** How far the rows bend round towards the front, from 0 (straight) to 1. */
  curve: number;
  /** Where the section's front left corner is. */
  x: number;
  y: number;
};

/** The label of the row count rows after first: A, B … Z, AA, AB …, or 1, 2, 3 … for a number. */
export function rowLabel(first: string, count: number): string {
  const start = first.trim().toUpperCase() || "A";
  if (/^\d+$/.test(start)) return String(Number(start) + count);
  if (!/^[A-Z]+$/.test(start)) return `${start}${count + 1}`;
  let n = [...start].reduce((sum, letter) => sum * 26 + (letter.charCodeAt(0) - 64), 0) + count;
  let label = "";
  while (n > 0) {
    const letter = (n - 1) % 26;
    label = String.fromCharCode(65 + letter) + label;
    n = Math.floor((n - 1) / 26);
  }
  return label;
}

/** Why a layout can't be drawn, or null when it can. */
export function layoutProblem(l: Layout): "rows" | "perRow" | "tooMany" | "place" | null {
  if (!Number.isInteger(l.rows) || l.rows < 1 || l.rows > 200) return "rows";
  if (!Number.isInteger(l.perRow) || l.perRow < 1 || l.perRow > 500) return "perRow";
  if (l.rows * l.perRow > maxSectionSeats) return "tooMany";
  if (!(l.x >= 0 && l.y >= 0)) return "place";
  const end = layoutSection(l).reduce((m, s) => Math.max(m, s.x, s.y), 0);
  return end > maxPlace ? "place" : null;
}

/**
 * Draws a section as rows of seats numbered from 1, left to right as seen from the front. With a
 * curve, each row's ends come forward, as in a theatre that wraps round its stage.
 */
export function layoutSection(l: Layout): SeatDraft[] {
  const seats: SeatDraft[] = [];
  const width = (l.perRow - 1) * seatPitch;
  const bend = Math.max(0, Math.min(1, l.curve)) * width * 0.25;
  for (let r = 0; r < l.rows; r++) {
    const row = rowLabel(l.firstRow, r);
    for (let s = 0; s < l.perRow; s++) {
      const across = l.perRow === 1 ? 0 : (s / (l.perRow - 1)) * 2 - 1;
      seats.push({
        row,
        number: String(s + 1),
        x: round(l.x + s * seatPitch),
        y: round(l.y + bend + r * rowPitch - bend * across * across),
        kind: "standard",
      });
    }
  }
  return seats;
}

const round = (v: number) => Math.round(v * 10) / 10;

/** A count with its noun, such as "1 seat" or "1,200 seats"; words are the singular and the plural. */
export function counted(n: number, words: readonly string[], lang: string): string {
  return `${n.toLocaleString(lang)} ${n === 1 ? words[0] : words[1]}`;
}

/** The next kind when a seat is marked: standard, then wheelchair space, then companion seat. */
export function nextKind(kind: SeatKind): SeatKind {
  return kind === "standard" ? "wheelchair" : kind === "wheelchair" ? "companion" : "standard";
}

export type Box = { x: number; y: number; width: number; height: number };

/** The area seats take, with room round the edge; a small square when there are none. */
export function bounds(seats: { x: number; y: number }[], pad = seatPitch): Box {
  if (seats.length === 0) return { x: 0, y: 0, width: 100, height: 60 };
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const s of seats) {
    minX = Math.min(minX, s.x);
    minY = Math.min(minY, s.y);
    maxX = Math.max(maxX, s.x);
    maxY = Math.max(maxY, s.y);
  }
  return { x: minX - pad, y: minY - pad, width: maxX - minX + 2 * pad, height: maxY - minY + 2 * pad };
}

/** Where a new section goes when nothing else is said: under what the venue has. */
export function nextPlace(seats: { x: number; y: number }[]): { x: number; y: number } {
  if (seats.length === 0) return { x: 0, y: 0 };
  const b = bounds(seats, 0);
  return { x: Math.max(0, b.x), y: Math.min(maxPlace, b.y + b.height + 3 * rowPitch) };
}

export type Direction = "left" | "right" | "up" | "down";

/**
 * The seat an arrow key moves to from seats[index]: along its row, or to the nearest seat across in
 * the row in front (up) or behind (down). Rows keep the order they are drawn in. Stays put at an edge.
 */
export function neighbour(seats: { row: string; x: number }[], index: number, direction: Direction): number {
  const rows: number[][] = [];
  const rowOf = new Map<string, number>();
  seats.forEach((s, i) => {
    if (!rowOf.has(s.row)) {
      rowOf.set(s.row, rows.length);
      rows.push([]);
    }
    rows[rowOf.get(s.row)!].push(i);
  });
  const r = rowOf.get(seats[index].row)!;
  const at = rows[r].indexOf(index);
  switch (direction) {
    case "left":
      return rows[r][Math.max(0, at - 1)];
    case "right":
      return rows[r][Math.min(rows[r].length - 1, at + 1)];
    case "up":
    case "down": {
      const other = rows[direction === "up" ? r - 1 : r + 1];
      if (!other) return index;
      const x = seats[index].x;
      return other.reduce((best, i) => (Math.abs(seats[i].x - x) < Math.abs(seats[best].x - x) ? i : best), other[0]);
    }
  }
}
