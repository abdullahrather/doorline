import { expect, test, type Page } from "@playwright/test";
import { seeded } from "./visits";

/** Opens the seeded event from its card on the home page, and returns every animation that ran meanwhile. */
async function openEvent(page: Page): Promise<string[]> {
  const { slug } = seeded();
  await page.goto("/en");
  await page.waitForLoadState("networkidle");
  // Every animation that runs, with how long it lasts, read on each frame.
  await page.evaluate(() => {
    const seen = new Set<string>();
    (window as unknown as { seen: Set<string> }).seen = seen;
    const read = () => {
      for (const animation of document.getAnimations()) {
        const effect = animation.effect as KeyframeEffect;
        const name = animation instanceof CSSAnimation ? animation.animationName : "";
        seen.add(`${effect.pseudoElement ?? effect.target?.nodeName} ${name} ${effect.getComputedTiming().duration}`);
      }
      requestAnimationFrame(read);
    };
    read();
  });
  await page.locator(`a[href="/en/events/${slug}"]`).click();
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await page.waitForTimeout(800);
  return page.evaluate(() => [...(window as unknown as { seen: Set<string> }).seen]);
}

test("opening an event grows its card into the event's hero and slides the page forward", async ({ page }) => {
  const ran = await openEvent(page);
  expect(ran.some((a) => a.startsWith("::view-transition-group(event-hero)")), ran.join("\n")).toBe(true);
  expect(ran.some((a) => / slide-in /.test(a)), ran.join("\n")).toBe(true);
  expect(ran.some((a) => / rise-in /.test(a)), ran.join("\n")).toBe(true);
});

test("with reduced motion, nothing moves", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  const ran = await openEvent(page);
  // The browser still opens a view transition, but nothing in it, or anywhere else, takes any time.
  const moving = ran.filter((a) => Number(a.split(" ").at(-1)) > 1);
  expect(moving, moving.join("\n")).toEqual([]);
});
