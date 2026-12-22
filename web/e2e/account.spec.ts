import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import { call, signedInFile, tokenFromMail } from "./seed";

test("a person downloads their data, then deletes their account", async ({ page }) => {
  const email = `leaving-${Date.now().toString(36)}@example.com`;
  const password = "a pass phrase to forget";
  await call("POST", "/auth/signup", { email, password, name: "Noor Haddad", locale: "en" });
  await call("POST", "/auth/verify-email", { token: await tokenFromMail(email, "/verify-email") });
  await page.goto("/en/sign-in");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("main").getByRole("button", { name: "Sign in" }).click();

  const downloading = page.waitForEvent("download");
  await page.getByRole("link", { name: "Download my data" }).click();
  const download = await downloading;
  expect(download.suggestedFilename()).toBe("doorline-my-data.json");
  expect(JSON.parse(readFileSync(await download.path(), "utf8")).account).toMatchObject({ email, name: "Noor Haddad" });

  await page.getByText("Delete account…").click();
  await page.getByLabel("Your password").fill("not it at all");
  await page.getByRole("button", { name: "Delete my account for good" }).click();
  await expect(page.getByText("This password is wrong.")).toBeVisible();
  await page.getByLabel("Your password").fill(password);
  await page.getByRole("button", { name: "Delete my account for good" }).click();
  await expect(page.getByRole("heading", { name: "Your account is deleted" })).toBeVisible();
  await page.goto("/en/account");
  await expect(page).toHaveURL(/sign-in/);
});

test.describe(() => {
  test.use({ storageState: signedInFile });
  test("an organiser with orders to come is told why they can't leave yet", async ({ page }) => {
    await page.goto("/en/account");
    await page.getByText("Delete account…").click();
    await page.getByLabel("Your password").fill("accessible pass phrase");
    await page.getByRole("button", { name: "Delete my account for good" }).click();
    await expect(page.getByText("orders for events that haven't ended")).toBeVisible();
  });
});
