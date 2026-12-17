import { formLog } from "@/lib/forms/log";
import { runGuestFromEnv } from "@/lib/guests/runtime";
import { readWeeklyConfig } from "@/lib/weekly/config";
import { handleWeeklyCron } from "@/lib/weekly/cron";
import { DEFAULT_BUDGET_MS } from "@/lib/weekly/job";
import { runWeeklyFromEnv } from "@/lib/weekly/runtime";

/**
 * The daily email job (vercel.json: every day at 13:00 UTC, 6:30 PM India
 * time): the weekly announcement emails, then the guest emails
 * (src/lib/guests/job.ts, their own switch). Vercel cron calls it with GET
 * and "Authorization: Bearer <CRON_SECRET>"; everything else is refused
 * (src/lib/weekly/cron.ts). Sending pauses between emails (Resend's rate
 * limit). The two jobs share one time budget of 40 seconds
 * (DEFAULT_BUDGET_MS in src/lib/weekly/job.ts): the guest emails get what
 * the weekly emails left; a job that runs out records "partial" and the
 * next run sends the rest. 60 seconds is the longest a Hobby-plan function
 * may run without fluid compute, so it holds on any plan; raise both only
 * once the project's plan and fluid compute setting are confirmed.
 */
export const maxDuration = 60;

export async function GET(request: Request): Promise<Response> {
  const config = readWeeklyConfig(process.env);
  if (!config.cronSecret) formLog("error", "weekly_not_configured", { missing: ["CRON_SECRET"] });
  const started = Date.now();
  return handleWeeklyCron(
    request,
    config,
    () => runWeeklyFromEnv(config),
    () => runGuestFromEnv(config, Math.max(0, DEFAULT_BUDGET_MS - (Date.now() - started))),
  );
}
