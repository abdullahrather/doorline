// Performance budgets for the key pages (see "Checks" in docs/development.md). Run after the browser checks,
// whose seed made the event, the order and the signed-in organiser these pages need.
import { readFileSync } from "node:fs";

const web = process.env.WEB_URL ?? "http://localhost:3000";
const seeded = JSON.parse(readFileSync("e2e/.state/seeded.json", "utf8"));
const session = JSON.parse(readFileSync("e2e/.state/signed-in.json", "utf8")).cookies.find((c) => c.name === "doorline_session");

const config = {
  ci: {
    collect: {
      url: [
        `${web}/en`,
        `${web}/en/events/${seeded.slug}`,
        `${web}/en/orders/${encodeURIComponent(seeded.freeOrder)}`,
        `${web}/en/dashboard/${seeded.organisation}/events/${seeded.event}`,
      ],
      numberOfRuns: 3,
      chromePath: process.env.CHROME_PATH,
      // Real throttling (slow 4G, a four times slower CPU): the simulated kind can't model a page that streams
      // in, and counts its text as waiting for every script.
      settings: { throttlingMethod: "devtools", chromeFlags: "--headless=new --no-sandbox", extraHeaders: JSON.stringify({ Cookie: `doorline_session=${session.value}` }) },
    },
    assert: {
      assertions: {
        "largest-contentful-paint": ["error", { maxNumericValue: 2500, aggregationMethod: "median-run" }],
        "cumulative-layout-shift": ["error", { maxNumericValue: 0.1, aggregationMethod: "median-run" }],
        "total-blocking-time": ["error", { maxNumericValue: 200, aggregationMethod: "median-run" }],
        "resource-summary:script:size": ["error", { maxNumericValue: 200000, aggregationMethod: "median-run" }],
      },
    },
    upload: { target: "filesystem", outputDir: ".lighthouseci/reports" },
  },
};
export default config;
