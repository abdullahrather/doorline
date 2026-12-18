import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import manifest from "./manifest";

/** A PNG's width and height, from its header. */
function pngSize(path: string): string {
  const bytes = readFileSync(path);
  expect(bytes.subarray(1, 4).toString()).toBe("PNG");
  return `${bytes.readUInt32BE(16)}x${bytes.readUInt32BE(20)}`;
}

describe("manifest", () => {
  it("names icons that exist at the sizes it says, including a maskable one", () => {
    const icons = manifest().icons ?? [];
    for (const icon of icons) expect(pngSize(`public${icon.src}`)).toBe(icon.sizes);
    expect(icons.some((icon) => icon.purpose === "maskable")).toBe(true);
    expect(icons.map((icon) => icon.sizes)).toEqual(expect.arrayContaining(["192x192", "512x512"]));
  });

  it("opens standalone at the start, which picks the visitor's language", () => {
    expect(manifest()).toMatchObject({ start_url: "/", scope: "/", display: "standalone" });
  });
});
