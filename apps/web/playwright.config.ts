import { defineConfig } from "@playwright/test";

/**
 * E2E tests. Requires the API (port 4000) and web dev server (port 5173)
 * running with a migrated+seeded database. Playwright reuses existing
 * servers when they are already up.
 */
export default defineConfig({
  testDir: "./tests/e2e",
  timeout: 45_000,
  retries: 0,
  workers: 1,
  reporter: "list",
  use: {
    baseURL: "http://localhost:5173",
    trace: "retain-on-failure",
  },
  webServer: [
    {
      command: "npx tsx src/index.ts",
      cwd: "../api",
      url: "http://localhost:4000/api/health",
      reuseExistingServer: true,
      timeout: 30_000,
    },
    {
      command: "npx vite --port 5173",
      url: "http://localhost:5173",
      reuseExistingServer: true,
      timeout: 30_000,
    },
  ],
});
