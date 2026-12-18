import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { seededFile, type Seeded } from "./seed";

const seeded = (): Seeded => JSON.parse(readFileSync(seededFile, "utf8"));

/** Whether the focused element shows where focus is: an outline, a ring or a moved skip link. */
const focusShows = (page: Page) =>
  page.evaluate(() => {
    const el = document.activeElement as HTMLElement | null;
    if (!el || el === document.body) return { shown: false, what: "nothing" };
    const style = getComputedStyle(el);
    const shown = (style.outlineStyle !== "none" && parseFloat(style.outlineWidth) > 0) || style.boxShadow !== "none";
    return { shown, what: `${el.tagName.toLowerCase()} "${(el.getAttribute("aria-label") ?? el.textContent ?? "").trim().slice(0, 40)}"` };
  });

test.beforeEach(async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
});

test("the first Tab offers a skip link to the page's content", async ({ page }) => {
  await page.goto(`/en/events/${seeded().slug}`);
  await page.waitForLoadState("networkidle");
  await page.keyboard.press("Tab");
  const skip = page.getByRole("link", { name: "Skip to content" });
  await expect(skip).toBeFocused();
  await expect(skip).toBeInViewport();
  await page.keyboard.press("Enter");
  await expect(page.locator("#content")).toBeFocused();
  // The next Tab goes on from the content, past the header.
  await page.keyboard.press("Tab");
  expect(await page.evaluate(() => document.querySelector("header")!.contains(document.activeElement))).toBe(false);
});

for (const path of ["/en", "/en/sign-in", "/en/sign-up"]) {
  test(`every stop shows focus on ${path}`, async ({ page }) => {
    await page.goto(path);
    await page.waitForLoadState("networkidle");
    for (let i = 0; i < 15; i++) {
      await page.keyboard.press("Tab");
      const focus = await focusShows(page);
      // Past the last stop, focus leaves the page: every stop has been seen.
      if (focus.what === "nothing" && i > 0) break;
      expect(focus.shown, `focus not visible on ${focus.what}`).toBe(true);
    }
  });
}

test("seats are chosen with the keyboard alone, and Escape gives focus back", async ({ page }) => {
  await page.goto(`/en/events/${seeded().slug}`);
  await page.waitForLoadState("networkidle");
  const more = page.getByRole("button", { name: "One more Stalls seat" });
  await more.focus();
  await page.keyboard.press("Enter");
  const open = page.getByRole("button", { name: "Choose 1 on the map" });
  await open.focus();
  await page.keyboard.press("Enter");
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  // Into the map: one stop for the section, then arrows and Space.
  await dialog.getByRole("checkbox").first().waitFor();
  const first = dialog.locator('[role="checkbox"][tabindex="0"]');
  await first.focus();
  expect((await focusShows(page)).shown).toBe(true);
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Space");
  await expect(dialog.getByRole("checkbox", { checked: true })).toHaveCount(1);
  await expect(dialog.getByText("1 of 1 chosen")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(page.getByRole("button", { name: "Change seats" })).toBeFocused();
});
