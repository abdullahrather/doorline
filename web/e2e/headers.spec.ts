import { expect, test, type Page } from "@playwright/test";
import { signedInFile } from "./seed";
import { seeded, visits } from "./visits";

/** Collects what the content security policy blocks on a page, from its first script on. */
async function blockedOn(page: Page): Promise<() => Promise<string[]>> {
  await page.addInitScript(() => {
    const blocked: string[] = [];
    Object.assign(window, { blocked });
    document.addEventListener("securitypolicyviolation", (e) => blocked.push(`${e.effectiveDirective}: ${e.blockedURI}`));
  });
  return () => page.evaluate(() => (window as unknown as { blocked: string[] }).blocked);
}

for (const visit of visits) {
  test.describe(() => {
    if (visit.signedIn) test.use({ storageState: signedInFile });
    test(`the content policy blocks nothing: ${visit.name}`, async ({ page }) => {
      const blocked = await blockedOn(page);
      await page.goto(visit.path(seeded()));
      await page.waitForLoadState("networkidle");
      await visit.then?.(page);
      expect(await blocked()).toEqual([]);
    });
  });
}

test("the waiting room's puzzle is solved in its worker", async ({ page }) => {
  const blocked = await blockedOn(page);
  await page.goto(`/en/events/${seeded().rush}`);
  await page.getByRole("button", { name: "Join the queue" }).click();
  await expect(page.getByRole("button", { name: "One more Standing" })).toBeVisible({ timeout: 20_000 });
  expect(await blocked()).toEqual([]);
});

test("every answer carries the security headers", async ({ request }) => {
  for (const path of ["/en", `/en/orders/${encodeURIComponent(seeded().freeOrder)}`, "/en/events/no-such-event", "/offline.html"]) {
    const headers = (await request.get(path)).headers();
    expect(headers["content-security-policy"], path).toContain("frame-ancestors 'none'");
    expect(headers["x-content-type-options"], path).toBe("nosniff");
    expect(headers["referrer-policy"], path).toBe("strict-origin-when-cross-origin");
    expect(headers["x-powered-by"], path).toBeUndefined();
  }
});

test("a page may load Stripe's script and frame, and no one else's", async ({ page }) => {
  // Nothing leaves the machine: these answers stand in for Stripe and for a stranger.
  await page.route(/stripe\.com|stranger\.example/, (route) => route.fulfill({ contentType: "text/html", body: "" }));
  const blocked = await blockedOn(page);
  await page.goto("/en");
  const load = (origin: string) =>
    page.evaluate(async (from) => {
      for (const tag of ["script", "iframe"] as const) {
        const el = Object.assign(document.createElement(tag), { src: `${from}/v3/` });
        await new Promise((done) => {
          el.onload = el.onerror = done;
          setTimeout(done, 1000); // a blocked frame may say nothing
          document.body.append(el);
        });
      }
    }, origin);
  await load("https://js.stripe.com");
  expect(await blocked()).toEqual([]);
  await load("https://stranger.example");
  expect(await blocked()).toEqual(["script-src-elem: https://stranger.example/v3/", "frame-src: https://stranger.example"]);
});
