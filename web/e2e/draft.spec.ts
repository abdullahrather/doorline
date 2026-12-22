import { expect, test } from "@playwright/test";
import { signedInFile } from "./seed";
import { seeded } from "./visits";

test.use({ storageState: signedInFile });

test("a text written from notes fills the form, can be taken back and isn't saved by itself", async ({ page }) => {
  const { organisation, event } = seeded();
  await page.goto(`/en/dashboard/${organisation}/events/${event}`);
  const form = page.locator("form").filter({ has: page.locator("#event-name") });
  const name = form.getByLabel("Name");
  const description = form.getByLabel("Description");
  const before = { name: await name.inputValue(), description: await description.inputValue() };

  await page.getByText("Write from notes").click();
  await page.getByLabel("Your notes").fill("open air, 3 bands");
  await page.getByRole("button", { name: "Write the text" }).click();
  await expect(page.getByText("Writing. This can take a minute.")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Harbour Lights" })).toBeVisible();
  await expect(page.getByText("When do doors open?")).toBeVisible();
  await expect(page.getByLabel("Your notes")).toHaveValue("open air, 3 bands");
  await expect(name).toHaveValue(before.name);

  await page.getByRole("button", { name: "Use this text" }).click();
  await expect(name).toHaveValue("Harbour Lights");
  await expect(description).toHaveValue(/^Three bands play by the water\.\n\nBring a jacket/);

  // A try that fails keeps the text and says so.
  await page.getByLabel("Your notes").fill("no answer");
  await page.getByRole("button", { name: "Write it again" }).click();
  await expect(page.getByText("The AI gave no usable answer.")).toBeVisible();
  await expect(name).toHaveValue("Harbour Lights");

  await page.getByRole("button", { name: "Put my text back" }).click();
  await expect(name).toHaveValue(before.name);
  await expect(description).toHaveValue(before.description);

  await page.getByRole("button", { name: "Use this text" }).click();
  await page.reload();
  await expect(name).toHaveValue(before.name);
});
