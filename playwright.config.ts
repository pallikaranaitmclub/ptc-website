import { join } from "node:path";
import { defineConfig, devices } from "@playwright/test";
import { BEFORE_PORT, DURING_PORT, T_BEFORE, T_DURING, writeSeed } from "./e2e/celebration-seed";
import { FAILING_TURNSTILE_PORT, FAILING_TURNSTILE_SECRET, TEST_ENV } from "./e2e/forms-helpers";
import { ADMIN_PORT, writeAdminSeed } from "./e2e/admin-seed";
import { FEEDBACK_PORT, writeFeedbackSeed } from "./e2e/feedback-seed";
import { DAY_PORT, writeMeetingDaySeed } from "./e2e/meeting-day-seed";
import { TWO_STEP_PORT, writeTwoStepSeed } from "./e2e/two-step-seed";

const PORT = 3100;
const baseURL = `http://localhost:${PORT}`;

// The forms use the in-memory fake backend (never allowed in production,
// see src/lib/forms/config.ts) and Cloudflare's public Turnstile test keys.
// Every server, and the build, runs on a fixed clock (PTC_TEST_NOW, refused in
// production, src/lib/test-clock.ts): T_BEFORE unless a server sets its own, so
// no page a test reads depends on the real date.
const env = { NEXT_PUBLIC_SITE_URL: "http://localhost:3000", ...TEST_ENV, PTC_TEST_NOW: T_BEFORE };
const store = (port: number) => join(process.cwd(), ".fake-backend", `store-${port}.json`);
// Approved, pending and rejected wishes for the guestbook tests (invented names).
const seed = writeSeed();
// Guests, messages, RSVPs, wishes and a person for the admin tests (invented names).
const adminSeed = writeAdminSeed();
// A meeting on the fixed clock's day with booked roles, for the voting and feedback tests (invented names).
const feedbackSeed = writeFeedbackSeed();
// A meeting on the fixed clock's day with a Timer, an Ah-Counter and a registered guest, for the meeting-day tools (invented names).
const daySeed = writeMeetingDaySeed();
// Three admins (one without an authenticator app, one with, one waiting to be confirmed) for the two-step sign-in tests.
const twoStepSeed = writeTwoStepSeed();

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
  // Started in order: the first builds, the others reuse that build. 3101 has a
  // Turnstile secret that always fails and an empty guestbook. 3102 and 3103
  // fix the clock (PTC_TEST_NOW) before and during the 100th Milestone Meeting;
  // 3100, 3101 and the build use the "before" clock too, so what they prerender
  // and render per request is the same on any calendar day.
  // 3104 is the admin server: the fake sign-in (PTC_ADMIN_AUTH=fake, refused in
  // production) and its own store, so admin changes never disturb other tests.
  webServer: [
    {
      command: `pnpm build && pnpm start --port ${PORT}`,
      url: baseURL,
      timeout: 300_000,
      reuseExistingServer: !process.env.CI,
      env: { ...env, PTC_FAKE_STORE_FILE: store(PORT), PTC_FAKE_SEED_FILE: seed },
    },
    {
      command: `pnpm start --port ${FAILING_TURNSTILE_PORT}`,
      url: `http://localhost:${FAILING_TURNSTILE_PORT}`,
      timeout: 60_000,
      reuseExistingServer: !process.env.CI,
      env: { ...env, TURNSTILE_SECRET_KEY: FAILING_TURNSTILE_SECRET, PTC_FAKE_STORE_FILE: store(FAILING_TURNSTILE_PORT) },
    },
    ...[
      { port: BEFORE_PORT, now: T_BEFORE },
      { port: DURING_PORT, now: T_DURING },
    ].map(({ port, now }) => ({
      command: `pnpm start --port ${port}`,
      url: `http://localhost:${port}`,
      timeout: 60_000,
      reuseExistingServer: !process.env.CI,
      // BEFORE_PORT also has the guest emails' sender, for the welcome at once (e2e/guest-invites.spec.ts).
      env: { ...env, ...(port === BEFORE_PORT ? { WEEKLY_FROM_EMAIL: "Club Weekly Test <weekly@example.com>" } : {}), PTC_TEST_NOW: now, PTC_FAKE_STORE_FILE: store(port), PTC_FAKE_SEED_FILE: seed },
    })),
    {
      // Its own copy of the build (see next.config.ts), so its refreshed pages stay on this server.
      command: `rm -rf .next-e2e-admin && cp -r .next .next-e2e-admin && PTC_E2E_DIST_DIR=.next-e2e-admin pnpm start --port ${ADMIN_PORT}`,
      url: `http://localhost:${ADMIN_PORT}`,
      timeout: 60_000,
      reuseExistingServer: !process.env.CI,
      env: { ...env, PTC_ADMIN_AUTH: "fake", WEEKLY_FROM_EMAIL: "Club Weekly Test <weekly@example.com>", PTC_TEST_NOW: T_BEFORE, PTC_FAKE_STORE_FILE: store(ADMIN_PORT), PTC_FAKE_SEED_FILE: adminSeed },
    },
    {
      // Meeting feedback and voting (e2e/meeting-feedback.spec.ts): the fake sign-in and its own store and build copy.
      command: `rm -rf .next-e2e-feedback && cp -r .next .next-e2e-feedback && PTC_E2E_DIST_DIR=.next-e2e-feedback pnpm start --port ${FEEDBACK_PORT}`,
      url: `http://localhost:${FEEDBACK_PORT}`,
      timeout: 60_000,
      reuseExistingServer: !process.env.CI,
      env: { ...env, PTC_ADMIN_AUTH: "fake", PTC_TEST_NOW: T_BEFORE, PTC_FAKE_STORE_FILE: store(FEEDBACK_PORT), PTC_FAKE_SEED_FILE: feedbackSeed },
    },
    {
      // Meeting-day tools (e2e/meeting-day.spec.ts): check-in, attendance, Timer and Ah-Counter; the fake sign-in and its own store and build copy.
      command: `rm -rf .next-e2e-day && cp -r .next .next-e2e-day && PTC_E2E_DIST_DIR=.next-e2e-day pnpm start --port ${DAY_PORT}`,
      url: `http://localhost:${DAY_PORT}`,
      timeout: 60_000,
      reuseExistingServer: !process.env.CI,
      env: { ...env, PTC_ADMIN_AUTH: "fake", PTC_TEST_NOW: T_BEFORE, PTC_FAKE_STORE_FILE: store(DAY_PORT), PTC_FAKE_SEED_FILE: daySeed },
    },
    {
      // Two-step sign-in for admins (e2e/admin-two-step.spec.ts): the fake sign-in and its own store and build copy, because the switch it turns on stays on.
      command: `rm -rf .next-e2e-twostep && cp -r .next .next-e2e-twostep && PTC_E2E_DIST_DIR=.next-e2e-twostep pnpm start --port ${TWO_STEP_PORT}`,
      url: `http://localhost:${TWO_STEP_PORT}`,
      timeout: 60_000,
      reuseExistingServer: !process.env.CI,
      env: { ...env, PTC_ADMIN_AUTH: "fake", PTC_TEST_NOW: T_BEFORE, PTC_FAKE_STORE_FILE: store(TWO_STEP_PORT), PTC_FAKE_SEED_FILE: twoStepSeed },
    },
  ],
});
