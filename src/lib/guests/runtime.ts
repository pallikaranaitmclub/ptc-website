import "server-only";
import { siteSettings } from "@/content/seed";
import { getSiteSettings } from "@/lib/content/index";
import { selectBackendKind, type Env } from "@/lib/forms/config";
import { formLog } from "@/lib/forms/log";
import { directionsUrl, fullAddress } from "@/lib/links";
import { serverNow } from "@/lib/test-clock";
import { readWeeklyConfig, type WeeklyConfig } from "@/lib/weekly/config";
import { weeklyFakeStore, weeklyMail } from "@/lib/weekly/runtime";
import { FakeGuestStore } from "./fake-store";
import { runGuestJob } from "./job";
import type { GuestContext } from "./messages";
import { SupabaseGuestStore } from "./supabase-store";
import type { GuestJobStore, GuestRun } from "./store";
import { sendWelcomeNow, type WelcomeOutcome } from "./welcome";

/**
 * Builds one run of the guest email job from the environment: the same
 * settings, sender and transport as the weekly emails (ops/guest-emails.md).
 * With the real database: the guest_job_* doors with the anon key and
 * CRON_SECRET. With the fake backend (tests and local runs only): the fake
 * store and its outbox.
 */

/** The club's details for the guest emails, from the site settings (the built-in values when they cannot be read). */
export async function guestClub(): Promise<GuestContext["club"]> {
  const s = await getSiteSettings().catch(() => siteSettings);
  return {
    name: s.club.name,
    startTime: s.schedule.startTime,
    endTime: s.schedule.endTime,
    arriveBy: s.schedule.arriveBy,
    venueName: s.venue.name,
    address: fullAddress(s.venue),
    mapUrl: directionsUrl(s.venue),
    contactName: s.contact.name,
    whatsappDigits: s.contact.whatsappDigits,
  };
}

function guestStore(env: Env, config: WeeklyConfig): GuestJobStore | null {
  if (selectBackendKind(env) === "fake") {
    const fake = weeklyFakeStore();
    return fake ? new FakeGuestStore(fake, () => serverNow(env)) : null;
  }
  const url = env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const anonKey = env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim();
  if (!url || !anonKey || !config.cronSecret) return null;
  return SupabaseGuestStore.connect(url, anonKey, config.cronSecret);
}

/** The sender: WEEKLY_FROM_EMAIL. With the fake backend (its outbox needs no Resend key) also without RESEND_API_KEY. */
function guestFrom(env: Env, config: WeeklyConfig): string | null {
  if (config.mail) return config.mail.from;
  return selectBackendKind(env) === "fake" ? env.WEEKLY_FROM_EMAIL?.trim() || null : null;
}

/**
 * The welcome at once for the guest form (src/lib/forms/action-deps.ts):
 * the same doors, secret, sender and switch as the daily run, on the server
 * only. CRON_SECRET never leaves the server.
 */
export function guestWelcomeSender(env: Env = process.env): (registrationId: string) => Promise<WelcomeOutcome> {
  return (registrationId) => {
    const config = readWeeklyConfig(env);
    return sendWelcomeNow(
      { now: serverNow(env), store: guestStore(env, config), mail: weeklyMail(config), from: guestFrom(env, config), siteUrl: config.siteUrl, club: guestClub, log: formLog },
      registrationId,
    );
  };
}

/** budgetMs: what is left of the route's time budget after the weekly emails. */
export async function runGuestFromEnv(config: WeeklyConfig, budgetMs: number, env: Env = process.env): Promise<GuestRun> {
  const store = guestStore(env, config);
  if (!store) {
    formLog("error", "guest_not_configured", { missing: ["NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_ANON_KEY"] });
    throw new Error("guest store not configured");
  }
  return runGuestJob({
    now: serverNow(env),
    store,
    mail: weeklyMail(config),
    from: guestFrom(env, config),
    siteUrl: config.siteUrl,
    club: await guestClub(),
    log: formLog,
    budgetMs,
  });
}
