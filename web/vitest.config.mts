import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
      // server-only refuses to load outside React Server Components; tests run in Node.
      "server-only": fileURLToPath(new URL("./test/empty.ts", import.meta.url)),
    },
  },
  // e2e/ holds the browser checks, which Playwright runs.
  test: { environment: "node", exclude: ["e2e/**", "node_modules/**"] },
});
