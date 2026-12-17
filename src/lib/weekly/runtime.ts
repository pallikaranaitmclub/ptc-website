import "server-only";
import { siteSettings } from "@/content/seed";
import { getSiteSettings } from "@/lib/content/index";
import { selectBackendKind, type Env } from "@/lib/forms/config";
import type { FakeStore } from "@/lib/forms/backend/fake";
import { formLog } from "@/lib/forms/log";
import { resendTransport, type MailTransport } from "@/lib/forms/mail";
import { getFormsRuntime } from "@/lib/forms/runtime";
import { fullAddress } from "@/lib/links";
import { serverNow } from "@/lib/test-clock";
import type { WeeklyConfig } from "./config";
import { FakeWeeklyStore } from "./fake-store";
import { runWeeklyJob } from "./job";
import { SupabaseWeeklyStore } from "./supabase-store";
import type { WeeklyJobStore, WeeklyRun } from "./store";

/**
 * Builds one run of the weekly job from the environment. With the real
 * database: the weekly_job_* doors with the anon key and CRON_SECRET (no
 * service-role key) and Resend with RESEND_API_KEY. With the fake backend
 * (tests and local runs only): the fake store and its outbox.
 */

/** The fake store when the forms run on the fake backend, else null. */
export function weeklyFakeStore(): FakeStore | null {
  try {
    const runtime = getFormsRuntime();
    if (!runtime.ok || runtime.config.backend !== "fake") return null;
    return (runtime.backend as { fakeStore?: FakeStore }).fakeStore ?? null;
  } catch {
    return null;
  }
}

/** The transport for weekly emails: the fake outbox, or Resend when RESEND_API_KEY is set. */
export function weeklyMail(config: WeeklyConfig): MailTransport | null {
  const fake = weeklyFakeStore();
  if (fake) {
    const runtime = getFormsRuntime();
    return runtime.ok ? runtime.mail : null;
  }
  return config.mail ? resendTransport(config.mail.apiKey) : null;
}

/** The club's venue line from the site settings (the built-in values when they cannot be read). */
export async function weeklyVenue(): Promise<string> {
  const s = await getSiteSettings().catch(() => siteSettings);
  return `${s.venue.name}, ${fullAddress(s.venue)}`;
}

function weeklyStore(env: Env, config: WeeklyConfig): WeeklyJobStore | null {
  if (selectBackendKind(env) === "fake") {
    const fake = weeklyFakeStore();
    return fake ? new FakeWeeklyStore(fake, () => serverNow(env)) : null;
  }
  const url = env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const anonKey = env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim();
  if (!url || !anonKey || !config.cronSecret) return null;
  return SupabaseWeeklyStore.connect(url, anonKey, config.cronSecret);
}

export async function runWeeklyFromEnv(config: WeeklyConfig, env: Env = process.env): Promise<WeeklyRun> {
  const store = weeklyStore(env, config);
  if (!store) {
    formLog("error", "weekly_not_configured", { missing: ["NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_ANON_KEY"] });
    throw new Error("weekly store not configured");
  }
  if (config.missing.length > 0) formLog("warn", "weekly_settings_missing", { missing: config.missing });
  return runWeeklyJob({
    now: serverNow(env),
    store,
    mail: weeklyMail(config),
    from: config.mail?.from ?? null,
    siteUrl: config.siteUrl,
    venue: await weeklyVenue(),
    log: formLog,
  });
}
