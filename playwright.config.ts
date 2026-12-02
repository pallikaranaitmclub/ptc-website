import { join } from "node:path";
import { defineConfig, devices } from "@playwright/test";
import { FAILING_TURNSTILE_PORT, FAILING_TURNSTILE_SECRET, TEST_ENV } from "./e2e/forms-helpers";

const PORT = 3100;
const baseURL = `http://localhost:${PORT}`;

// The forms use the in-memory fake backend (never allowed in production,
// see src/lib/forms/config.ts) and Cloudflare's public Turnstile test keys.
const env = { NEXT_PUBLIC_SITE_URL: "http://localhost:3000", ...TEST_ENV };
const store = (port: number) => join(process.cwd(), ".fake-backend", `store-${port}.json`);

// Browser tests run against a production build, the same thing visitors get.
export default defineConfig({
  testDir: "./e2e",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: "list",
  use: {
    baseURL,
    trace: "off",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  // Started in order: the first builds, the second reuses that build with a
  // Turnstile secret that always fails.
  webServer: [
    {
      command: `pnpm build && pnpm start --port ${PORT}`,
      url: baseURL,
      timeout: 300_000,
      reuseExistingServer: !process.env.CI,
      env: { ...env, PTC_FAKE_STORE_FILE: store(PORT) },
    },
    {
      command: `pnpm start --port ${FAILING_TURNSTILE_PORT}`,
      url: `http://localhost:${FAILING_TURNSTILE_PORT}`,
      timeout: 60_000,
      reuseExistingServer: !process.env.CI,
      env: { ...env, TURNSTILE_SECRET_KEY: FAILING_TURNSTILE_SECRET, PTC_FAKE_STORE_FILE: store(FAILING_TURNSTILE_PORT) },
    },
  ],
});
