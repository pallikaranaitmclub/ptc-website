/**
 * Server settings for the public forms, read from the environment.
 * Pure functions over an env object so they are easy to test.
 * Missing values fail closed: the forms show the "not working" message and
 * nothing is saved. Logs name the missing variables, never their values.
 */

export type Env = Record<string, string | undefined>;

export type BackendKind = "supabase" | "fake";

/** The explicit flag the browser tests set to allow the fake backend in a production build. */
export const E2E_FAKE_FLAG = "PTC_E2E_ALLOW_FAKE_BACKEND";

/**
 * Which backend to use. Throws if the fake is asked for in production, so a
 * misconfigured deploy refuses to start instead of losing registrations.
 */
export function selectBackendKind(env: Env): BackendKind {
  const choice = (env.PTC_BACKEND ?? "").trim();
  if (choice === "" || choice === "supabase") return "supabase";
  if (choice !== "fake") {
    throw new Error(`PTC_BACKEND must be empty, "supabase" or "fake", not "${choice}".`);
  }
  if (env.VERCEL_ENV === "production") {
    throw new Error("PTC_BACKEND=fake is not allowed on a production deploy (VERCEL_ENV=production).");
  }
  if (env.NODE_ENV === "production" && env[E2E_FAKE_FLAG] !== "1") {
    throw new Error(`PTC_BACKEND=fake is not allowed when NODE_ENV=production unless ${E2E_FAKE_FLAG}=1 (browser tests only).`);
  }
  return "fake";
}

/**
 * Cloudflare's Turnstile test keys (site keys and secret keys) start with
 * 1x0000, 2x0000 or 3x0000; they always pass, always fail or always ask.
 * https://developers.cloudflare.com/turnstile/troubleshooting/testing/
 */
export function isTurnstileTestKey(key: string): boolean {
  return /^[123]x0000/.test(key.trim());
}

/**
 * Test keys are for local use and the browser tests only: never with the real
 * database, never on a Vercel production deploy, and never in a production
 * build unless the browser-test flag is set.
 */
export function turnstileTestKeysAllowed(env: Env, backend: BackendKind): boolean {
  if (backend === "supabase") return false;
  if (env.VERCEL_ENV === "production") return false;
  if (env.NODE_ENV === "production" && env[E2E_FAKE_FLAG] !== "1") return false;
  return true;
}

const TURNSTILE_KEYS = ["TURNSTILE_SECRET_KEY", "NEXT_PUBLIC_TURNSTILE_SITE_KEY"] as const;

export type FormsConfig = {
  backend: BackendKind;
  gateSecret: string;
  ipHashSalt: string;
  turnstileSecret: string;
  supabase: { url: string; anonKey: string } | null;
  /** null when any mail setting is missing: alerts are skipped and marked failed. */
  mail: { apiKey: string; from: string; to: string } | null;
  /** The address alerts go to (also used by the fake transport). */
  alertTo: string | null;
  alertFrom: string | null;
  fakeStoreFile: string | null;
  /** When set, Turnstile must report this hostname (SITE_HOSTNAME). */
  siteHostname: string | null;
};

/** `refused` names settings that are set but not allowed here (a Turnstile test key). */
export type ConfigResult = { ok: true; config: FormsConfig } | { ok: false; missing: string[]; refused?: string[] };

const value = (env: Env, name: string) => env[name]?.trim() || "";

/** Read and check the settings. Throws only for the forbidden fake-in-production case. */
export function readFormsConfig(env: Env): ConfigResult {
  const backend = selectBackendKind(env);
  const required = ["FORMS_GATE_SECRET", "IP_HASH_SALT", "TURNSTILE_SECRET_KEY"];
  if (backend === "supabase") required.push("NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_ANON_KEY");
  const missing = required.filter((name) => value(env, name) === "");
  const refused = turnstileTestKeysAllowed(env, backend)
    ? []
    : TURNSTILE_KEYS.filter((name) => isTurnstileTestKey(value(env, name)));
  if (refused.length > 0) return { ok: false, missing, refused };
  if (missing.length > 0) return { ok: false, missing };

  const apiKey = value(env, "RESEND_API_KEY");
  const from = value(env, "ALERT_FROM_EMAIL");
  const to = value(env, "VPM_ALERT_EMAIL");
  return {
    ok: true,
    config: {
      backend,
      gateSecret: value(env, "FORMS_GATE_SECRET"),
      ipHashSalt: value(env, "IP_HASH_SALT"),
      turnstileSecret: value(env, "TURNSTILE_SECRET_KEY"),
      supabase:
        backend === "supabase"
          ? { url: value(env, "NEXT_PUBLIC_SUPABASE_URL"), anonKey: value(env, "NEXT_PUBLIC_SUPABASE_ANON_KEY") }
          : null,
      mail: apiKey && from && to ? { apiKey, from, to } : null,
      alertTo: to || null,
      alertFrom: from || null,
      fakeStoreFile: backend === "fake" ? value(env, "PTC_FAKE_STORE_FILE") || null : null,
      siteHostname: value(env, "SITE_HOSTNAME").toLowerCase() || null,
    },
  };
}

/** Names of optional settings that are missing (for one startup warning). */
export function missingMailSettings(env: Env): string[] {
  return ["RESEND_API_KEY", "ALERT_FROM_EMAIL", "VPM_ALERT_EMAIL"].filter((name) => value(env, name) === "");
}
