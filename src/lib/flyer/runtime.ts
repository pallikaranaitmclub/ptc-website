import "server-only";
import { createClient } from "@supabase/supabase-js";
import { fetchWithTimeout } from "@/lib/forms/backend/supabase";
import { selectBackendKind, type Env } from "@/lib/forms/config";
import { formLog } from "@/lib/forms/log";
import { serverNow } from "@/lib/test-clock";
import type { WeeklyConfig } from "@/lib/weekly/config";
import { weeklyFakeStore, weeklyMail } from "@/lib/weekly/runtime";
import { WEEKLY_DOOR_TIMEOUT_MS } from "@/lib/weekly/supabase-store";
import { flyerPng } from "./image";
import { runFlyerJob, type FlyerOutcome, type FlyerStore } from "./job";
import { getFlyer } from "./load";
import { FakeFlyerStore, SupabaseFlyerStore } from "./store";

function flyerStore(env: Env, config: WeeklyConfig): FlyerStore | null {
  if (selectBackendKind(env) === "fake") {
    const fake = weeklyFakeStore();
    return fake ? new FakeFlyerStore(fake, () => serverNow(env)) : null;
  }
  const url = env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const anonKey = env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim();
  if (!url || !anonKey || !config.cronSecret) return null;
  const client = createClient(url, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { fetch: fetchWithTimeout(WEEKLY_DOOR_TIMEOUT_MS) },
  });
  return new SupabaseFlyerStore(client, config.cronSecret);
}

/** One run with the weekly emails' settings (CRON_SECRET, RESEND_API_KEY, WEEKLY_FROM_EMAIL). */
export async function runFlyerFromEnv(config: WeeklyConfig, env: Env = process.env): Promise<FlyerOutcome> {
  const store = flyerStore(env, config);
  if (!store) throw new Error("flyer store not configured");
  return runFlyerJob({ store, mail: weeklyMail(config), from: config.mail?.from ?? null, siteUrl: config.siteUrl, load: getFlyer, png: flyerPng, log: formLog });
}
