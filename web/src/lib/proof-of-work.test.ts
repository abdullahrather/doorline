import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { leadingZeroBits, solve } from "./proof-of-work";

describe("leadingZeroBits", () => {
  it("counts zero bits from the start", () => {
    expect(leadingZeroBits(new Uint8Array([0x80]))).toBe(0);
    expect(leadingZeroBits(new Uint8Array([0x01]))).toBe(7);
    expect(leadingZeroBits(new Uint8Array([0x00, 0x00, 0x3f]))).toBe(18);
    expect(leadingZeroBits(new Uint8Array([0x00, 0x00]))).toBe(16);
  });
});

describe("solve", () => {
  it("finds a nonce the server accepts: SHA-256 of challenge and nonce starts with the zero bits asked for", async () => {
    const nonce = await solve("Kq3VZ2H5WJ6TQ2XU", 12);
    const digest = createHash("sha256").update("Kq3VZ2H5WJ6TQ2XU" + nonce).digest();
    expect(leadingZeroBits(digest)).toBeGreaterThanOrEqual(12);
  });
});
