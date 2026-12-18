import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { call, signedInFile } from "./seed";
import { seeded } from "./visits";

test.use({ storageState: signedInFile });

/** Makes a venue to delete, and opens the venues page with its form open. */
async function venue(page: Page, name: string) {
  const token = JSON.parse(readFileSync(signedInFile, "utf8")).cookies[0].value;
  const { organisation } = seeded();
  await call("POST", `/organisations/${organisation}/venues`, { name, address: "1 Hold Street", city: "Leeds", country: "GB" }, token);
  await page.goto(`/en/dashboard/${organisation}/venues`);
  const row = page.getByRole("listitem").filter({ hasText: name });
  await row.getByText("Edit").click();
  return { row, remove: row.getByRole("button", { name: "Delete" }) };
}

test("a delete is held to confirm, and a short press only says so", async ({ page }) => {
  const name = `Hold Hall ${Date.now()}`;
  const { row, remove } = await venue(page, name);
  await remove.click();
  await expect(row.getByText("Press and hold to confirm.")).toBeVisible();
  await page.waitForTimeout(1200);
  await expect(page.getByText(name)).toBeVisible();

  await remove.hover();
  await page.mouse.down();
  await page.waitForTimeout(1200);
  await page.mouse.up();
  await expect(page.getByText(name)).toHaveCount(0);
});

test("holding Enter confirms too", async ({ page }) => {
  const name = `Key Hall ${Date.now()}`;
  const { remove } = await venue(page, name);
  await remove.focus();
  await page.keyboard.press("Enter");
  await page.waitForTimeout(1200);
  await expect(page.getByText(name)).toBeVisible();

  await page.keyboard.down("Enter");
  await page.waitForTimeout(1200);
  await page.keyboard.up("Enter");
  await expect(page.getByText(name)).toHaveCount(0);
});

test("a click that can't be held asks instead", async ({ page }) => {
  const name = `Ask Hall ${Date.now()}`;
  const { remove } = await venue(page, name);
  page.once("dialog", (dialog) => dialog.dismiss());
  await remove.dispatchEvent("click");
  await page.waitForTimeout(800);
  await expect(page.getByText(name)).toBeVisible();

  page.once("dialog", (dialog) => dialog.accept());
  await remove.dispatchEvent("click");
  await expect(page.getByText(name)).toHaveCount(0);
});
