import { expect, test } from "@playwright/test";
import { signedInFile } from "./seed";
import { seeded } from "./visits";

test.describe("about sales", () => {
  test.use({ storageState: signedInFile });

  test("a question is answered from the event's figures, and a follow-up sends the conversation", async ({ page }) => {
    await page.goto(`/en/dashboard/${seeded().organisation}`);
    await page.getByRole("link", { name: "Ask" }).click();
    const box = page.getByLabel("Your question");
    await box.fill("How many tickets are sold?");
    await box.press("Enter");
    await expect(page.getByText(/^\d+ tickets are sold so far\.$/)).toBeVisible();
    await expect(page.getByText("Read the event's report for this answer")).toBeVisible();
    await expect(page.getByText("The answer is ready.")).toBeAttached();

    const sent = page.waitForRequest((request) => request.url().endsWith("/ask/answer"));
    await box.fill("And now?");
    await page.getByRole("button", { name: "Ask", exact: true }).click();
    const { turns } = (await sent).postDataJSON();
    expect(turns.map((turn: { from: string }) => turn.from)).toEqual(["person", "model", "person"]);
    expect(turns[1].text).toMatch(/tickets are sold so far/);
  });

  test("an answer can be stopped, and keeps what was written", async ({ page }) => {
    await page.goto(`/en/dashboard/${seeded().organisation}/ask`);
    await page.getByLabel("Your question").fill("Tell me everything.");
    await page.getByLabel("Your question").press("Enter");
    const answer = page.getByText(/^more more more/);
    await expect(answer).toBeVisible();
    await page.getByRole("button", { name: "Stop" }).click();
    await expect(page.getByRole("listitem").getByText("Stopped.")).toBeVisible();
    const kept = await answer.textContent();
    await page.waitForTimeout(400);
    expect(await answer.textContent()).toBe(kept);
  });
});

test("a visitor's question is answered from the event's page", async ({ page }) => {
  await page.goto(`/en/events/${seeded().slug}`);
  const box = page.getByLabel("Your question");
  await box.fill("Where is it?");
  await box.press("Enter");
  await expect(page.getByText(/^It takes place at .+\.$/)).toBeVisible();
  await expect(page.getByText("The answer is ready.")).toBeAttached();
});
