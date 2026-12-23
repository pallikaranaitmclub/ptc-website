import "server-only";
import { createClient } from "@supabase/supabase-js";
import { fetchWithTimeout } from "@/lib/forms/backend/supabase";
import { selectBackendKind, type Env } from "@/lib/forms/config";
import { formLog } from "@/lib/forms/log";
import { serverNow } from "@/lib/test-clock";
import type { WeeklyConfig } from "@/lib/weekly/config";
import { weeklyFakeStore, weeklyMail } from "@/lib/weekly/runtime";
import { WEEKLY_DOOR_TIMEOUT_MS } from "@/lib/weekly/supabase-store";
import { FakeSpecialDaysStore } from "./fake-store";
import { runSpecialDaysJob, type SpecialDaysOutcome, type SpecialDaysStore } from "./job";
import { SupabaseSpecialDaysStore } from "./supabase-store";

function specialDaysStore(env: Env, config: WeeklyConfig): SpecialDaysStore | null {
  if (selectBackendKind(env) === "fake") {
    const fake = weeklyFakeStore();
    return fake ? new FakeSpecialDaysStore(fake, () => serverNow(env)) : null;
  }
  const url = env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const anonKey = env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim();
  if (!url || !anonKey || !config.cronSecret) return null;
  const client = createClient(url, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { fetch: fetchWithTimeout(WEEKLY_DOOR_TIMEOUT_MS) },
  });
  return new SupabaseSpecialDaysStore(client, config.cronSecret);
}

/** One run with the weekly emails' settings (CRON_SECRET, RESEND_API_KEY, WEEKLY_FROM_EMAIL). */
export async function runSpecialDaysFromEnv(config: WeeklyConfig, env: Env = process.env): Promise<SpecialDaysOutcome> {
  const store = specialDaysStore(env, config);
  if (!store) throw new Error("special days store not configured");
  return runSpecialDaysJob({ store, mail: weeklyMail(config), from: config.mail?.from ?? null, siteUrl: config.siteUrl, log: formLog });
}
