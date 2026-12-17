import { formLog } from "@/lib/forms/log";
import { readWeeklyConfig } from "@/lib/weekly/config";
import { handleWeeklyCron } from "@/lib/weekly/cron";
import { runWeeklyFromEnv } from "@/lib/weekly/runtime";

/**
 * The weekly announcement job (vercel.json: every day at 13:00 UTC, 6:30 PM
 * India time). Vercel cron calls it with GET and "Authorization: Bearer
 * <CRON_SECRET>"; everything else is refused (src/lib/weekly/cron.ts).
 * Sending pauses between emails (Resend's rate limit), so it may take a
 * while for a large club.
 */
export const maxDuration = 60;

export async function GET(request: Request): Promise<Response> {
  const config = readWeeklyConfig(process.env);
  if (!config.cronSecret) formLog("error", "weekly_not_configured", { missing: ["CRON_SECRET"] });
  return handleWeeklyCron(request, config, () => runWeeklyFromEnv(config));
}
