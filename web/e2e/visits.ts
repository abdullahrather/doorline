import { readFileSync } from "node:fs";
import { expect, type Page } from "@playwright/test";
import { seededFile, type Seeded } from "./seed";

/** The seeded data. Read once the seed has run, which is after the spec files are loaded. */
export const seeded = (): Seeded => JSON.parse(readFileSync(seededFile, "utf8"));
const token = (t: string) => encodeURIComponent(t);

export type Visit = { name: string; path: (s: Seeded) => string; signedIn?: boolean; then?: (page: Page) => Promise<void> };

/** Every kind of page, and how to reach it with the seeded data. */
export const visits: Visit[] = [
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
  {
    name: "event, question answered",
    path: (s) => `/en/events/${s.slug}`,
    then: async (page) => {
      await page.getByRole("button", { name: "How do I get my tickets?" }).click();
      await expect(page.getByText("It takes place at")).toBeVisible();
      await expect(page.getByRole("button", { name: "Ask", exact: true })).toBeVisible();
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
  {
    name: "account, deletion open",
    path: () => "/en/account",
    signedIn: true,
    then: async (page) => {
      await page.getByText("Delete account…").click();
      await expect(page.getByLabel("Your password")).toBeVisible();
    },
  },
  { name: "account deleted", path: () => "/en/account/deleted" },
  { name: "organisations", path: () => "/en/dashboard", signedIn: true },
  { name: "organisation events", path: (s) => `/en/dashboard/${s.organisation}`, signedIn: true },
  { name: "organisation events in German", path: (s) => `/de/dashboard/${s.organisation}`, signedIn: true },
  { name: "new event", path: (s) => `/en/dashboard/${s.organisation}/events/new`, signedIn: true },
  {
    name: "new event, text written from notes",
    path: (s) => `/en/dashboard/${s.organisation}/events/new`,
    signedIn: true,
    then: async (page) => {
      await page.getByText("Write from notes").click();
      await page.getByLabel("Your notes").fill("open air, 3 bands");
      await page.getByRole("button", { name: "Write the text" }).click();
      await page.getByRole("button", { name: "Use this text" }).click();
      await expect(page.getByRole("button", { name: "Put my text back" })).toBeVisible();
    },
  },
  { name: "dashboard event", path: (s) => `/en/dashboard/${s.organisation}/events/${s.event}`, signedIn: true },
  {
    name: "dashboard event, translated",
    path: (s) => `/en/dashboard/${s.organisation}/events/${s.event}`,
    signedIn: true,
    then: async (page) => {
      await page.getByText("German", { exact: true }).last().click();
      await page.getByRole("button", { name: "Translate with AI" }).click();
      await expect(page.getByText("Translated by AI. Check it, then save it.")).toBeVisible();
    },
  },
  { name: "ask about sales", path: (s) => `/en/dashboard/${s.organisation}/ask`, signedIn: true },
  {
    name: "ask about sales, answered",
    path: (s) => `/en/dashboard/${s.organisation}/ask`,
    signedIn: true,
    then: async (page) => {
      await page.getByRole("button", { name: "How are ticket sales going?" }).click();
      await expect(page.getByText("tickets are sold so far.")).toBeVisible();
      await expect(page.getByRole("button", { name: "Ask", exact: true })).toBeVisible();
    },
  },
  { name: "orders", path: (s) => `/en/dashboard/${s.organisation}/events/${s.event}/orders`, signedIn: true },
  { name: "attendees", path: (s) => `/en/dashboard/${s.organisation}/events/${s.event}/attendees`, signedIn: true },
  { name: "venues", path: (s) => `/en/dashboard/${s.organisation}/venues`, signedIn: true },
  { name: "seat map editor", path: (s) => `/en/dashboard/${s.organisation}/venues/${s.venue}`, signedIn: true },
  { name: "members", path: (s) => `/en/dashboard/${s.organisation}/members`, signedIn: true },
  { name: "settings", path: (s) => `/en/dashboard/${s.organisation}/settings`, signedIn: true },
];
