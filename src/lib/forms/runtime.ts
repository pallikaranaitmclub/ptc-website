import "server-only";
import { FakeFormsBackend, FakeMailTransport, FakeStore } from "./backend/fake";
import { SupabaseFormsBackend } from "./backend/supabase";
import { missingMailSettings, readFormsConfig, type Env } from "./config";
import { trustedIpHeaders } from "./ip";
import { formLog, type FormLogger } from "./log";
import { resendTransport } from "./mail";
import type { FormsRuntime } from "./pipeline";
import type { DoorsBackend } from "./backend/types";
import { fakeSeed } from "./backend/fake-seed";
import { readTestClock } from "@/lib/test-clock";
import { turnstileVerifier } from "./turnstile";

/**
 * Builds the forms runtime once per server process from the environment.
 * Kept on globalThis so every route shares one fake store in tests.
 */

const KEY = Symbol.for("ptc.forms.runtime");
type Holder = { [KEY]?: FormsRuntime<DoorsBackend> };

export function buildFormsRuntime(env: Env): FormsRuntime<DoorsBackend> {
  const result = readFormsConfig(env); // throws if the fake is asked for in production
  if (!result.ok) return result;
  const { config } = result;
  const verifyTurnstile = turnstileVerifier(config.turnstileSecret, fetch, { hostname: config.siteHostname });
  if (config.backend === "fake") {
    // The browser tests can fix the fake database's clock (PTC_TEST_NOW) and seed its tables.
    const clock = readTestClock(env);
    const store = new FakeStore(config.fakeStoreFile, fakeSeed(env.PTC_FAKE_SEED_FILE));
    return {
      ok: true,
      config,
      backend: new FakeFormsBackend({ store, gateSecret: config.gateSecret, now: clock ? () => clock : undefined }),
      mail: new FakeMailTransport(store),
      verifyTurnstile,
    };
  }
  return {
    ok: true,
    config,
    backend: new SupabaseFormsBackend(config.supabase!.url, config.supabase!.anonKey),
    mail: config.mail ? resendTransport(config.mail.apiKey) : null,
    verifyTurnstile,
  };
}

export function getFormsRuntime(): FormsRuntime<DoorsBackend> {
  const holder = globalThis as Holder;
  holder[KEY] ??= buildFormsRuntime(process.env);
  return holder[KEY];
}

/**
 * Called once at server start (instrumentation.ts). Throws for a forbidden
 * setup (the fake backend in production). Settings that leave the forms off
 * are logged as errors by name; the forms then show the generic message.
 */
export function checkFormsAtStartup(
  env: Env = process.env,
  log: FormLogger = formLog,
  runtime: FormsRuntime<DoorsBackend> = getFormsRuntime(),
): void {
  if (!runtime.ok) {
    if (runtime.refused && runtime.refused.length > 0) {
      // A Cloudflare test key always passes: refused with the real database and in production.
      log("error", "turnstile_test_key_refused", { refused: runtime.refused });
    }
    if (runtime.missing.length > 0) log("error", "forms_not_configured", { missing: runtime.missing });
    return;
  }
  if (runtime.config.backend === "supabase" && trustedIpHeaders(env).length === 0) {
    // Not on Vercel and no TRUSTED_IP_HEADER: every submission will be refused (see ip.ts).
    log("error", "no_trusted_ip_header", {});
  }
  const mailMissing = missingMailSettings(env);
  if (runtime.config.backend === "supabase" && mailMissing.length > 0) {
    log("warn", "alerts_not_configured", { missing: mailMissing });
  }
  log("info", "forms_ready", { backend: runtime.config.backend });
}
