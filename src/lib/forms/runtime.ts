import "server-only";
import { FakeFormsBackend, FakeMailTransport, FakeStore } from "./backend/fake";
import { SupabaseFormsBackend } from "./backend/supabase";
import { missingMailSettings, readFormsConfig, type Env } from "./config";
import { formLog } from "./log";
import { resendTransport } from "./mail";
import type { FormsRuntime } from "./pipeline";
import { turnstileVerifier } from "./turnstile";

/**
 * Builds the forms runtime once per server process from the environment.
 * Kept on globalThis so every route shares one fake store in tests.
 */

const KEY = Symbol.for("ptc.forms.runtime");
type Holder = { [KEY]?: FormsRuntime };

export function buildFormsRuntime(env: Env): FormsRuntime {
  const result = readFormsConfig(env); // throws if the fake is asked for in production
  if (!result.ok) return { ok: false, missing: result.missing };
  const { config } = result;
  if (config.backend === "fake") {
    const store = new FakeStore(config.fakeStoreFile);
    return {
      ok: true,
      config,
      backend: new FakeFormsBackend({ store, gateSecret: config.gateSecret }),
      mail: new FakeMailTransport(store),
      verifyTurnstile: turnstileVerifier(config.turnstileSecret),
    };
  }
  return {
    ok: true,
    config,
    backend: new SupabaseFormsBackend(config.supabase!.url, config.supabase!.anonKey),
    mail: config.mail ? resendTransport(config.mail.apiKey) : null,
    verifyTurnstile: turnstileVerifier(config.turnstileSecret),
  };
}

export function getFormsRuntime(): FormsRuntime {
  const holder = globalThis as Holder;
  holder[KEY] ??= buildFormsRuntime(process.env);
  return holder[KEY];
}

/** Called once at server start (instrumentation.ts). Throws for a forbidden setup. */
export function checkFormsAtStartup(): void {
  const runtime = getFormsRuntime();
  if (!runtime.ok) {
    formLog("error", "forms_not_configured", { missing: runtime.missing });
    return;
  }
  const mailMissing = missingMailSettings(process.env);
  if (runtime.config.backend === "supabase" && mailMissing.length > 0) {
    formLog("warn", "alerts_not_configured", { missing: mailMissing });
  }
  formLog("info", "forms_ready", { backend: runtime.config.backend });
}
