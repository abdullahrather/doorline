import { defineConfig, devices } from "@playwright/test";

/**
 * Browser checks against a running website and API (see "Checks" in docs/development.md). WEB_URL, API_URL and
 * MAILPIT_URL say where they are; the defaults are the local Docker Compose stack and `npm run dev`.
 */
export default defineConfig({
  testDir: "e2e",
  globalSetup: "./e2e/seed.ts",
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
  use: { baseURL: process.env.WEB_URL ?? "http://localhost:3000", trace: "retain-on-failure" },
  // Stands in for the AI model; the API reaches it when started with AI_BASE_URL=http://localhost:8300/v1.
  webServer: { command: "node e2e/model.mjs", port: 8300, reuseExistingServer: !process.env.CI },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
});
