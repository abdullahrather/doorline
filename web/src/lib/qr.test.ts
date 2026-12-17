import QRCode from "qrcode";
import { describe, expect, it } from "vitest";
import { qrPath } from "./qr";

/** Draws the path back into a grid of dark modules. */
function cells(d: string, size: number): boolean[] {
  const grid = new Array<boolean>(size * size).fill(false);
  for (const [, x, y, run] of d.matchAll(/M(\d+) (\d+)h(\d+)v1h-\d+z/g)) {
    for (let i = 0; i < Number(run); i++) grid[Number(y) * size + Number(x) + i] = true;
  }
  return grid;
}

describe("qrPath", () => {
  it("draws exactly the code's dark modules", () => {
    // As long as a ticket code: 156 characters.
    const text = "A".repeat(100) + "b-_".repeat(18) + "xy";
    const { size, d } = qrPath(text);
    const { modules } = QRCode.create(text, { errorCorrectionLevel: "M" });
    expect(size).toBe(modules.size);
    expect(cells(d, size)).toEqual(Array.from(modules.data, Boolean));
  });

  it("merges a row's neighbouring modules into one rectangle", () => {
    // The finder pattern's top edge is a run of seven.
    expect(qrPath("x").d.startsWith("M0 0h7v1h-7z")).toBe(true);
  });
});
