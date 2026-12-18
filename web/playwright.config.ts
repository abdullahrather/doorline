import { defineConfig, devices } from "@playwright/test";

/**
 * Browser checks against a running website and API (see "Checks" in the README). WEB_URL, API_URL and
 * MAILPIT_URL say where they are; the defaults are the local Docker Compose stack and `npm run dev`.
 */
export default defineConfig({
  testDir: "e2e",
  globalSetup: "./e2e/seed.ts",
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
  use: { baseURL: process.env.WEB_URL ?? "http://localhost:3000", trace: "retain-on-failure" },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
});
