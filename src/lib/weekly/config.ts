/**
 * Settings of the weekly email job, read from the environment (pure, so it
 * is easy to test). Missing values fail closed: without CRON_SECRET the
 * route refuses every call; without the mail settings or the site address
 * the job records "not_configured" and sends nothing. Logs name missing
 * variables, never their values.
 */
import type { Env } from "@/lib/forms/config";

export type WeeklyConfig = {
  /** null when missing or shorter than 16 characters. */
  cronSecret: string | null;
  mail: { apiKey: string; from: string } | null;
  /** The origin for links in the emails (https; plain http only with the fake backend). */
  siteUrl: string | null;
  /** Names of the settings that are missing or not usable. */
  missing: string[];
};

/** Vercel suggests a random CRON_SECRET of at least 16 characters. */
export const CRON_SECRET_MIN = 16;

const value = (env: Env, name: string) => env[name]?.trim() || "";

function readSiteUrl(raw: string, fake: boolean): string | null {
  try {
    const url = new URL(raw);
    return url.protocol === "https:" || (fake && url.protocol === "http:") ? url.origin : null;
  } catch {
    return null;
  }
}

export function readWeeklyConfig(env: Env): WeeklyConfig {
  const secret = value(env, "CRON_SECRET");
  const apiKey = value(env, "RESEND_API_KEY");
  const from = value(env, "WEEKLY_FROM_EMAIL");
  const siteUrl = readSiteUrl(value(env, "NEXT_PUBLIC_SITE_URL"), value(env, "PTC_BACKEND") === "fake");
  const cronSecret = secret.length >= CRON_SECRET_MIN ? secret : null;
  const missing = [
    ...(cronSecret ? [] : ["CRON_SECRET"]),
    ...(apiKey ? [] : ["RESEND_API_KEY"]),
    ...(from ? [] : ["WEEKLY_FROM_EMAIL"]),
    ...(siteUrl ? [] : ["NEXT_PUBLIC_SITE_URL"]),
  ];
  return { cronSecret, mail: apiKey && from ? { apiKey, from } : null, siteUrl, missing };
}
