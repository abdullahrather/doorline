import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import { call, signedInFile } from "./seed";
import { seeded } from "./visits";

test.use({ storageState: signedInFile });

test("a translation shows on the page in its language once it is saved, until it is removed", async ({ page }) => {
  const token = JSON.parse(readFileSync(signedInFile, "utf8")).cookies[0].value;
  const { organisation, venue } = seeded();
  // An event of its own, so the other checks don't see it change.
  const base = `/organisations/${organisation}/events`;
  const starts = Date.now() + 40 * 24 * 3600 * 1000;
  const event = await call<{ id: string; slug: string }>(
    "POST",
    base,
    { venue_id: venue, name: "Paper Moons – Encore", description: "The whole new album.", starts_at: new Date(starts), ends_at: new Date(starts + 3600_000), time_zone: "Europe/London", currency: "GBP" },
    token,
  );
  await call("POST", `${base}/${event.id}/ticket-types`, { name: "Standing", price_minor: 0, quantity: 10, max_per_order: 2 }, token);
  await call("POST", `${base}/${event.id}/publish`, undefined, token);

  const dashboard = `/en/dashboard/${organisation}/events/${event.id}`;
  const heading = page.getByRole("heading", { level: 1 });
  const section = page.locator("section").filter({ has: page.getByRole("heading", { name: "In other languages" }) });
  const german = section.getByRole("listitem").last();
  await page.goto(dashboard);
  await german.getByText("German", { exact: true }).click();
  await german.getByLabel("Name").fill("Mein Titel");
  await german.getByRole("button", { name: "Translate with AI" }).click();
  await expect(german.getByLabel("Name")).toHaveValue("Papiermonde – Live");
  await german.getByRole("button", { name: "Put my text back" }).click();
  await expect(german.getByLabel("Name")).toHaveValue("Mein Titel");
  await german.getByRole("button", { name: "Translate with AI" }).click();
  await expect(german.getByLabel("Name")).toHaveValue("Papiermonde – Live");
  await expect(german.getByText("Shown to visitors")).toHaveCount(0);
  await german.getByRole("button", { name: "Save this version" }).click();
  await expect(german.getByText("Shown to visitors")).toBeVisible();

  await page.goto(`/de/events/${event.slug}`);
  await expect(heading).toHaveText("Papiermonde – Live");
  await expect(page.getByText("Die Paper Moons spielen ihr ganzes neues Album.")).toBeVisible();
  await page.goto(`/en/events/${event.slug}`);
  await expect(heading).toHaveText("Paper Moons – Encore");

  await page.goto(dashboard);
  await german.getByText("German", { exact: true }).click();
  const remove = german.getByRole("button", { name: "Remove this version" });
  await remove.hover();
  await page.mouse.down();
  await expect(remove).toHaveCount(0);
  await page.mouse.up();
  await expect(german.getByLabel("Name")).toHaveValue("");
  await page.goto(`/de/events/${event.slug}`);
  await expect(heading).toHaveText("Paper Moons – Encore");
});
