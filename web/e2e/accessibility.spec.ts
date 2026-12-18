import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { signedInFile } from "./seed";
import { seeded, visits } from "./visits";

/** Fails with every WCAG 2.2 A and AA problem axe finds on the page as it is now. */
async function audit(page: Page) {
  const { violations } = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22a", "wcag22aa"]).analyze();
  const found = violations.map(
    (v) =>
      `${v.id} (${v.impact}): ${v.help}\n` +
      v.nodes
        .slice(0, 6)
        .map((n) => `    ${n.target.join(" ")}: ${n.failureSummary?.replace(/\s+/g, " ")}`)
        .join("\n"),
  );
  expect(found, found.join("\n")).toEqual([]);
}


for (const colorScheme of ["light", "dark"] as const) {
  test.describe(`${colorScheme} mode`, () => {
    for (const visit of visits) {
      test.describe(() => {
        if (visit.signedIn) test.use({ storageState: signedInFile });
        test(visit.name, async ({ page }) => {
          await page.emulateMedia({ colorScheme, reducedMotion: "reduce" });
          await page.goto(visit.path(seeded()));
          await page.waitForLoadState("networkidle");
          await visit.then?.(page);
          await audit(page);
        });
      });
    }
  });
}
