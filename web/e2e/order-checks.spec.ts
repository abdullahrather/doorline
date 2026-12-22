import { expect, test } from "@playwright/test";
import { signedInFile } from "./seed";
import { seeded } from "./visits";

test.use({ storageState: signedInFile });

test("orders from one mailbox are listed, and explained when asked", async ({ page }) => {
  await page.goto(`/en/dashboard/${seeded().organisation}/events/${seeded().event}`);
  const group = page.getByRole("listitem").filter({ has: page.getByRole("heading", { name: "Several addresses, one mailbox" }) });
  await expect(group.getByText("Orders: 2 · Tickets: 3")).toBeVisible();
  await group.getByText("Show the orders").click();
  await expect(group.getByText("+again@example.com")).toBeVisible();
  await group.getByRole("button", { name: "Explain with AI" }).click();
  await expect(group.getByRole("heading", { name: "How it could be harmless" })).toBeVisible();
  await expect(group.getByText("Two orders went to one mailbox.")).toBeVisible();
});
