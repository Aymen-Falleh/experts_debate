import { defineConfig } from "@playwright/test";

// `mocked` fakes the API and costs nothing. `live` runs real debates against the Docker stack:
// each one spends roughly 13-25 requests of Groq's small daily free quota, so run it deliberately.
export default defineConfig({
  testDir: "./e2e",
  workers: 1,
  reporter: "list",
  use: {
    baseURL: process.env.E2E_BASE_URL ?? "http://localhost:3200",
    channel: "chrome", // the installed Google Chrome, no browser download
    screenshot: "only-on-failure",
  },
  projects: [
    { name: "mocked", testMatch: "mocked.spec.ts" },
    { name: "live", testMatch: "live.spec.ts", timeout: 300_000 },
  ],
});
