import { createHmac, randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, type Page } from "@playwright/test";
import { emptyFakeState, type FakeState } from "../src/lib/forms/backend/fake";

/**
 * The header the browser tests use to say which visitor IP a request comes
 * from. The server trusts it only because TRUSTED_IP_HEADER names it below;
 * x-forwarded-for is never trusted (src/lib/forms/ip.ts).
 */
export const TEST_IP_HEADER = "x-ptc-test-client-ip";

/** Test-only values, shared with playwright.config.ts. None of these are real secrets. */
export const TEST_ENV = {
  TRUSTED_IP_HEADER: TEST_IP_HEADER,
  PTC_BACKEND: "fake",
  PTC_E2E_ALLOW_FAKE_BACKEND: "1",
  PTC_E2E_ALLOW_TEST_CLOCK: "1",
  FORMS_GATE_SECRET: "test-gate-secret-not-real",
  IP_HASH_SALT: "test-salt-not-real",
  NEXT_PUBLIC_TURNSTILE_SITE_KEY: "1x00000000000000000000AA",
  TURNSTILE_SECRET_KEY: "1x0000000000000000000000000000000AA",
  ALERT_FROM_EMAIL: "website@example.com",
  VPM_ALERT_EMAIL: "vpm-alerts@example.com",
  RESEND_API_KEY: "",
};

/** Second server: same build, Turnstile secret that always fails. */
export const FAILING_TURNSTILE_PORT = 3101;
export const FAILING_TURNSTILE_SECRET = "2x0000000000000000000000000000000AA";

export function storeFile(port: number): string {
  return join(process.cwd(), ".fake-backend", `store-${port}.json`);
}

export function readStore(port = 3100): FakeState {
  try {
    return { ...emptyFakeState(), ...(JSON.parse(readFileSync(storeFile(port), "utf8")) as Partial<FakeState>) };
  } catch {
    return emptyFakeState();
  }
}

/** A documentation-range IPv6 address unique to a test. */
export function uniqueIp(): string {
  return `2001:db8::${randomBytes(2).toString("hex")}:${randomBytes(2).toString("hex")}`;
}

/** Send a unique IP in the trusted test header for every request of this page. */
export async function useUniqueIp(page: Page): Promise<string> {
  const ip = uniqueIp();
  await page.setExtraHTTPHeaders({ [TEST_IP_HEADER]: ip });
  return ip;
}

export function ipHash(ip: string): string {
  return createHmac("sha256", TEST_ENV.IP_HASH_SALT).update(ip).digest("hex");
}

export function uniqueName(first: string): string {
  return `${first} Test${randomBytes(3).toString("hex")}`;
}

/** Wait until the Turnstile test widget has put its token in the form. */
export async function waitForTurnstile(page: Page): Promise<void> {
  await expect(page.locator('input[name="cf-turnstile-response"]')).toHaveValue(/.+/, { timeout: 20_000 });
}

/**
 * Cloudflare's Turnstile script, as a small stand-in, for tests that pin the
 * browser clock with page.clock. page.clock also reaches Turnstile's own
 * iframe, and the real widget refuses a clock that is far from the real time
 * (console: "[Cloudflare Turnstile] Error: 200100", no token). The pinned test
 * clock (T_BEFORE, 2 Dec 2026) is a day or more from the real date on any later
 * day, so those tests would pass or fail by calendar date. The stand-in keeps
 * the widget contract the site relies on (src/components/forms/Turnstile.tsx):
 * render() puts a hidden cf-turnstile-response input in the box and calls back
 * with Cloudflare's test token; reset() issues a new one. The server still
 * checks every token with Cloudflare siteverify and the test secret, so the
 * always-pass and always-fail secrets behave as before. Tests on pages that do
 * not work out dates in the browser (contact, guestbook, admin sign-in) keep
 * the real widget.
 */
const TURNSTILE_STAND_IN = `(() => {
  const TOKEN = "XXXX.DUMMY.TOKEN.XXX";
  const widgets = new Map();
  let n = 0;
  const issue = (w) => { w.input.value = TOKEN; setTimeout(() => w.opts.callback && w.opts.callback(TOKEN), 0); };
  window.turnstile = {
    render(el, opts) {
      const id = "stand-in-" + ++n;
      const input = document.createElement("input");
      input.type = "hidden";
      input.name = "cf-turnstile-response";
      el.appendChild(input);
      const w = { input, opts };
      widgets.set(id, w);
      issue(w);
      return id;
    },
    reset(id) { const w = widgets.get(id); if (w) { w.input.value = ""; issue(w); } },
    remove(id) { const w = widgets.get(id); if (w) { w.input.remove(); widgets.delete(id); } },
    getResponse(id) { return widgets.get(id) ? widgets.get(id).input.value : undefined; },
  };
})();`;

/** Pin the browser clock to the servers' test clock; Turnstile then needs the stand-in above. */
export async function pinBrowserClock(page: Page, at: string): Promise<void> {
  await page.clock.setFixedTime(new Date(at));
  await page.route(/^https:\/\/challenges\.cloudflare\.com\/turnstile\/v0\/api\.js/, (route) =>
    route.fulfill({ status: 200, contentType: "text/javascript", body: TURNSTILE_STAND_IN }),
  );
}
