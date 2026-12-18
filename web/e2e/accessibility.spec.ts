import { readFileSync } from "node:fs";
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { seededFile, signedInFile, type Seeded } from "./seed";

// Read once the seed has run, which is after this file is loaded.
const seeded = (): Seeded => JSON.parse(readFileSync(seededFile, "utf8"));
const token = (t: string) => encodeURIComponent(t);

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

type Visit = { name: string; path: (s: Seeded) => string; signedIn?: boolean; then?: (page: Page) => Promise<void> };

const visits: Visit[] = [
  { name: "home", path: () => "/en" },
  { name: "home in German", path: () => "/de" },
  { name: "event", path: (s) => `/en/events/${s.slug}` },
  {
    name: "event, tickets chosen",
    path: (s) => `/en/events/${s.slug}`,
    then: async (page) => {
      await page.getByRole("button", { name: "One more Standing" }).click();
      await expect(page.getByRole("group", { name: "Your details" })).toBeVisible();
    },
  },
  {
    name: "event, seat map open",
    path: (s) => `/en/events/${s.slug}`,
    then: async (page) => {
      await page.getByRole("button", { name: "One more Stalls seat" }).click();
      await page.getByRole("button", { name: "Choose 1 on the map" }).click();
      await expect(page.getByRole("dialog")).toBeVisible();
      await page.getByRole("button", { name: "Best available" }).click();
    },
  },
  { name: "missing event", path: () => "/en/events/no-such-event" },
  { name: "order waiting for payment", path: (s) => `/en/orders/${token(s.paidOrder)}` },
  { name: "confirmed order", path: (s) => `/en/orders/${token(s.freeOrder)}` },
  { name: "printable tickets", path: (s) => `/en/orders/${token(s.freeOrder)}/tickets` },
  { name: "ticket someone was sent", path: (s) => `/en/tickets/${token(s.heldTicket)}` },
  { name: "ticket sent", path: () => "/en/tickets/sent" },
  { name: "sign in", path: () => "/en/sign-in" },
  { name: "sign up", path: () => "/en/sign-up" },
  { name: "forgot password", path: () => "/en/forgot-password" },
  { name: "reset password", path: () => "/en/reset-password?token=expired" },
  { name: "verify email", path: () => "/en/verify-email?token=expired" },
  { name: "invitation", path: () => "/en/invitation?token=expired" },
  { name: "offline page", path: () => "/offline.html" },
  { name: "account", path: () => "/en/account", signedIn: true },
  { name: "organisations", path: () => "/en/dashboard", signedIn: true },
  { name: "organisation events", path: (s) => `/en/dashboard/${s.organisation}`, signedIn: true },
  { name: "new event", path: (s) => `/en/dashboard/${s.organisation}/events/new`, signedIn: true },
  { name: "dashboard event", path: (s) => `/en/dashboard/${s.organisation}/events/${s.event}`, signedIn: true },
  { name: "attendees", path: (s) => `/en/dashboard/${s.organisation}/events/${s.event}/attendees`, signedIn: true },
  { name: "venues", path: (s) => `/en/dashboard/${s.organisation}/venues`, signedIn: true },
  { name: "seat map editor", path: (s) => `/en/dashboard/${s.organisation}/venues/${s.venue}`, signedIn: true },
  { name: "members", path: (s) => `/en/dashboard/${s.organisation}/members`, signedIn: true },
  { name: "settings", path: (s) => `/en/dashboard/${s.organisation}/settings`, signedIn: true },
];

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
