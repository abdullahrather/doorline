import { expect, test, type Page } from "@playwright/test";
import { call, signedInFile } from "./seed";
import { seeded } from "./visits";

/** What record writes down when the event page's stand-in is drawn. */
const standIn = "stand-in";

/** Starts writing down every animation that runs, with how long it lasts, on each frame. */
async function record(page: Page) {
  await page.evaluate((standIn) => {
    const seen = new Set<string>();
    (window as unknown as { seen: Set<string> }).seen = seen;
    const read = () => {
      if (document.querySelector("[aria-busy] .bg-night")) seen.add(standIn);
      for (const animation of document.getAnimations()) {
        const effect = animation.effect as KeyframeEffect;
        const name =
          animation instanceof CSSAnimation ? animation.animationName : animation instanceof CSSTransition ? `transition:${animation.transitionProperty}` : "";
        seen.add(`${effect.pseudoElement ?? effect.target?.nodeName} ${name} ${effect.getComputedTiming().duration}`);
      }
      requestAnimationFrame(read);
    };
    read();
  }, standIn);
}

/** Every animation that ran since record. */
const recorded = (page: Page) => page.evaluate(() => [...(window as unknown as { seen: Set<string> }).seen]);

/** Opens the seeded event from its card on the home page, and returns every animation that ran meanwhile. */
async function openEvent(page: Page): Promise<string[]> {
  const { slug } = seeded();
  await page.goto("/en");
  await page.waitForLoadState("networkidle");
  await record(page);
  await page.locator(`a[href="/en/events/${slug}"]`).click();
  // The event's own heading: the home page has one too, which is there from the start.
  await expect(page.getByRole("heading", { level: 1, name: "Paper Moons" })).toBeVisible();
  await page.waitForTimeout(800);
  return recorded(page);
}

test("opening an event grows its card into the event's hero and slides the page forward", async ({ page }) => {
  const ran = await openEvent(page);
  expect(ran.some((a) => a.startsWith("::view-transition-group(event-hero)")), ran.join("\n")).toBe(true);
  expect(ran.some((a) => / slide-in /.test(a)), ran.join("\n")).toBe(true);
  // The content rises in where a stand-in was. When it comes at once there is none, and it slides in with the page.
  expect(ran.some((a) => / rise-in /.test(a)), ran.join("\n")).toBe(ran.includes(standIn));
});

test("an event opened by its address shows its content without a transition in the way", async ({ page }) => {
  await page.addInitScript(() => {
    const start = document.startViewTransition.bind(document);
    const counted = window as unknown as { transitions: number };
    counted.transitions = 0;
    document.startViewTransition = (...given) => {
      counted.transitions++;
      return start(...given);
    };
  });
  await page.goto(`/en/events/${seeded().slug}`);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await page.waitForLoadState("networkidle");
  expect(await page.evaluate(() => (window as unknown as { transitions: number }).transitions)).toBe(0);
});

test("with reduced motion, nothing moves", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  const ran = await openEvent(page);
  // The browser still opens a view transition, but nothing in it, or anywhere else, takes any time.
  const moving = ran.filter((a) => Number(a.split(" ").at(-1)) > 1);
  expect(moving, moving.join("\n")).toEqual([]);
});

test("a ticket type that sells out while the buyer chooses it changes in place", async ({ page }) => {
  const { slug, lastFew } = seeded();
  await page.goto(`/en/events/${slug}`);
  await page.waitForLoadState("networkidle");
  await page.getByRole("button", { name: "One more Last few" }).click();
  await page.getByLabel("Name").fill("Dana Reyes");
  await page.getByLabel("Email address").fill(`dana-${Date.now()}@example.com`);
  // Someone else takes the last one.
  await call("POST", `/public/events/${slug}/orders`, {
    name: "Eli Park",
    email: `eli-${Date.now()}@example.com`,
    locale: "en",
    items: [{ ticket_type_id: lastFew, quantity: 1 }],
  });
  // The button shows its work: it is marked busy and its light sweeps along it.
  await page.evaluate(() => {
    const busy: string[] = [];
    (window as unknown as { busy: string[] }).busy = busy;
    new MutationObserver((changes) => {
      for (const change of changes) if ((change.target as Element).getAttribute("aria-busy") === "true") busy.push((change.target as Element).textContent ?? "");
    }).observe(document.body, { attributes: true, attributeFilter: ["aria-busy"], subtree: true });
  });
  await record(page);
  await page.getByRole("button", { name: "Get free tickets" }).click();

  const row = page.getByRole("listitem").filter({ hasText: "Last few" });
  await expect(row.getByText("Sold out")).toBeVisible();
  await expect(row.getByRole("button", { name: "One more Last few" })).toHaveCount(0);
  await expect(row.getByText("There aren't that many left.")).toBeVisible();
  await page.waitForTimeout(600);
  const ran = await recorded(page);
  expect(ran.some((a) => / pop-in /.test(a)), ran.join("\n")).toBe(true);
  expect(ran.some((a) => / shrink-out /.test(a)), ran.join("\n")).toBe(true);
  expect(ran.some((a) => / sweep /.test(a)), ran.join("\n")).toBe(true);
  expect(await page.evaluate(() => (window as unknown as { busy: string[] }).busy)).toContain("Get free tickets");
  // Nothing is chosen any more, so there is nothing to send.
  await expect(page.getByRole("button", { name: "Get free tickets" })).toHaveCount(0);
});

test.describe("dashboard", () => {
  test.use({ storageState: signedInFile });

  test("the account menu grows out of the avatar and shrinks back into it", async ({ page }) => {
    await page.goto("/en/dashboard");
    await page.waitForLoadState("networkidle");
    const menu = page.getByRole("button", { name: /Account menu/ });
    const signOut = page.getByRole("button", { name: "Sign out" });
    await expect(signOut).toBeHidden();
    await record(page);
    await menu.click();
    await expect(signOut).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(signOut).toBeHidden();
    await expect(menu).toBeFocused();
    const ran = await recorded(page);
    expect(ran.filter((a) => a.startsWith("DIV transition:scale")).length, ran.join("\n")).toBeGreaterThan(0);
  });

  /** Toggles the first edit panel and returns its heights, read on each frame. */
  async function panelHeights(page: Page, toggle: () => Promise<void>) {
    const panel = page.locator("details.disclosure").first();
    await panel.evaluate((details) => {
      const seen: number[] = [];
      (window as unknown as { heights: number[] }).heights = seen;
      const read = () => {
        seen.push(Math.round(details.getBoundingClientRect().height));
        if (seen.length < 40) requestAnimationFrame(read);
      };
      read();
    });
    await toggle();
    await page.waitForTimeout(700);
    return page.evaluate(() => (window as unknown as { heights: number[] }).heights);
  }
  /** The heights a panel passed through on its way, neither shut nor open. */
  const between = (seen: number[]) => {
    const low = Math.min(...seen);
    const high = Math.max(...seen);
    return seen.filter((h) => h > low + 20 && h < high - 20);
  };

  test("with reduced motion, an edit panel opens and shuts at once", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto(`/en/dashboard/${seeded().organisation}/venues`);
    await page.waitForLoadState("networkidle");
    const opening = await panelHeights(page, () => page.getByText("Edit").first().click());
    expect(between(opening), opening.join(",")).toEqual([]);
    const closing = await panelHeights(page, () => page.getByText("Edit").first().click());
    expect(between(closing), closing.join(",")).toEqual([]);
  });

  test("an edit panel grows open and shrinks shut", async ({ page }) => {
    await page.goto(`/en/dashboard/${seeded().organisation}/venues`);
    await page.waitForLoadState("networkidle");
    // The browser doesn't list a panel's transition among its animations, so its height is measured on each frame.
    const opening = await panelHeights(page, () => page.getByText("Edit").first().click());
    expect(between(opening).length, opening.join(",")).toBeGreaterThan(0);
    const closing = await panelHeights(page, () => page.getByText("Edit").first().click());
    expect(between(closing).length, closing.join(",")).toBeGreaterThan(0);
  });
});
