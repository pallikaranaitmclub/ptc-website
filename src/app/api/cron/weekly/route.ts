import { formLog } from "@/lib/forms/log";
import { readWeeklyConfig } from "@/lib/weekly/config";
import { handleWeeklyCron } from "@/lib/weekly/cron";
import { runWeeklyFromEnv } from "@/lib/weekly/runtime";

/**
 * The weekly announcement job (vercel.json: every day at 13:00 UTC, 6:30 PM
 * India time). Vercel cron calls it with GET and "Authorization: Bearer
 * <CRON_SECRET>"; everything else is refused (src/lib/weekly/cron.ts).
 * Sending pauses between emails (Resend's rate limit). The job stops
 * starting new sends after 40 seconds (DEFAULT_BUDGET_MS in
 * src/lib/weekly/job.ts) and records the run as "partial"; people it did not
 * reach are not claimed, so the next run sends theirs. 60 seconds is the
 * longest a Hobby-plan function may run without fluid compute, so it holds
 * on any plan; raise both only once the project's plan and fluid compute
 * setting are confirmed.
 */
export const maxDuration = 60;

export async function GET(request: Request): Promise<Response> {
  const config = readWeeklyConfig(process.env);
  if (!config.cronSecret) formLog("error", "weekly_not_configured", { missing: ["CRON_SECRET"] });
  return handleWeeklyCron(request, config, () => runWeeklyFromEnv(config));
}
