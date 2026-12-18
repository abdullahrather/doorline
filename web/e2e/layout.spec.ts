import { expect, test } from "@playwright/test";
import { signedInFile } from "./seed";
import { seeded, visits } from "./visits";

// A phone, a tablet, a laptop and a wide screen.
const widths = [390, 768, 1280, 1920];

for (const width of widths) {
  test.describe(`${width} px wide`, () => {
    test.use({ viewport: { width, height: 900 } });
    for (const visit of visits) {
      test.describe(() => {
        if (visit.signedIn) test.use({ storageState: signedInFile });
        test(visit.name, async ({ page }) => {
          await page.emulateMedia({ reducedMotion: "reduce" });
          await page.goto(visit.path(seeded()));
          await page.waitForLoadState("networkidle");
          await visit.then?.(page);
          // Nothing may stick out of the box it sits in, unless that box scrolls or clips on its own.
          const sticking = await page.evaluate(() => {
            const contains = (el: Element) => ["auto", "scroll", "hidden", "clip"].includes(getComputedStyle(el).overflowX);
            const name = (el: Element) => `${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ""}.${[...el.classList].slice(0, 4).join(".")}`;
            const found: string[] = [];
            const walk = (box: Element, edge: number) => {
              for (const el of box.children) {
                const style = getComputedStyle(el);
                if (style.position === "fixed" || style.position === "absolute" || style.display === "none") continue;
                const right = el.getBoundingClientRect().right;
                if (right > edge + 1) found.push(`${name(el)} ends at ${Math.round(right)} px, its box at ${Math.round(edge)} px`);
                else if (!contains(el)) walk(el, el.getBoundingClientRect().right - parseFloat(style.paddingRight) - parseFloat(style.borderRightWidth));
              }
            };
            walk(document.body, document.documentElement.clientWidth);
            return found.slice(0, 8);
          });
          expect(sticking, sticking.join("\n")).toEqual([]);
          expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
        });
      });
    }
  });
}
