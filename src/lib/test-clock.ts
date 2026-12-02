/**
 * A fixed "now" for browser tests, set with PTC_TEST_NOW (an ISO UTC instant).
 * Refused exactly like the fake backend (src/lib/forms/config.ts): never on a
 * Vercel production deploy, and in a production build only with the
 * browser-test flag. Startup (instrumentation.ts) checks it, so a deploy
 * that sets it by mistake refuses to start.
 */

type Env = Record<string, string | undefined>;

export const TEST_CLOCK_VAR = "PTC_TEST_NOW";
/** Set only by the browser tests (playwright.config.ts). */
export const E2E_CLOCK_FLAG = "PTC_E2E_ALLOW_TEST_CLOCK";

const ISO_UTC = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?Z$/;

/** The test clock, or null when it is off. Throws when it is not allowed or not valid. */
export function readTestClock(env: Env): Date | null {
  const raw = env[TEST_CLOCK_VAR]?.trim();
  if (!raw) return null;
  if (env.VERCEL_ENV === "production") {
    throw new Error(`${TEST_CLOCK_VAR} is not allowed on a production deploy (VERCEL_ENV=production).`);
  }
  if (env.NODE_ENV === "production" && env[E2E_CLOCK_FLAG] !== "1") {
    throw new Error(`${TEST_CLOCK_VAR} is not allowed when NODE_ENV=production unless ${E2E_CLOCK_FLAG}=1 (browser tests only).`);
  }
  if (!ISO_UTC.test(raw)) throw new Error(`${TEST_CLOCK_VAR} must be an ISO UTC instant like 2026-12-13T10:30:00Z.`);
  return new Date(raw);
}

/** The time the server should use: the test clock if set, else the real time. */
export function serverNow(env: Env = process.env): Date {
  return readTestClock(env) ?? new Date();
}
