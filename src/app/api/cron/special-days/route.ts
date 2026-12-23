import { formLog } from "@/lib/forms/log";
import { runSpecialDaysFromEnv } from "@/lib/special-days/runtime";
import { readWeeklyConfig } from "@/lib/weekly/config";
import { cronAuthorized } from "@/lib/weekly/cron";

/**
 * The birthday and anniversary alert (vercel.json: 01:30 and 05:30 UTC, about
 * 7 and 11 AM India time; the later run only sends when the first one failed
 * or a date was added since). Same guard as /api/cron/weekly:
 * "Authorization: Bearer <CRON_SECRET>". The answer is the outcome only.
 */
export const maxDuration = 60;

const json = (status: number, body: unknown) => Response.json(body, { status, headers: { "Cache-Control": "no-store" } });

export async function GET(request: Request): Promise<Response> {
  const config = readWeeklyConfig(process.env);
  if (!config.cronSecret) {
    formLog("error", "special_days_not_configured", { missing: ["CRON_SECRET"] });
    return json(503, { error: "not_configured" });
  }
  if (!cronAuthorized(request.headers.get("authorization"), config.cronSecret)) return json(401, { error: "unauthorized" });
  try {
    const outcome = await runSpecialDaysFromEnv(config);
    return json(outcome === "failed" || outcome === "not_configured" ? 500 : 200, { outcome });
  } catch {
    formLog("error", "special_days_run", { outcome: "failed", code: "store" });
    return json(500, { error: "failed" });
  }
}
