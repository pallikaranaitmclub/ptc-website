import { runFlyerFromEnv } from "@/lib/flyer/runtime";
import { formLog } from "@/lib/forms/log";
import { readWeeklyConfig } from "@/lib/weekly/config";
import { cronAuthorized } from "@/lib/weekly/cron";

/**
 * The flyer email (vercel.json: Thursdays at 04:30 and 08:30 UTC, about 10 AM and
 * 2 PM India time; the later run only sends when the first one failed or had no
 * meeting). Same guard as /api/cron/weekly:
 * "Authorization: Bearer <CRON_SECRET>". The answer is the outcome only.
 */
export const maxDuration = 60;

const json = (status: number, body: unknown) => Response.json(body, { status, headers: { "Cache-Control": "no-store" } });

export async function GET(request: Request): Promise<Response> {
  const config = readWeeklyConfig(process.env);
  if (!config.cronSecret) {
    formLog("error", "flyer_not_configured", { missing: ["CRON_SECRET"] });
    return json(503, { error: "not_configured" });
  }
  if (!cronAuthorized(request.headers.get("authorization"), config.cronSecret)) return json(401, { error: "unauthorized" });
  try {
    const outcome = await runFlyerFromEnv(config);
    return json(outcome === "failed" || outcome === "not_configured" ? 500 : 200, { outcome });
  } catch {
    formLog("error", "flyer_run", { outcome: "failed", code: "store" });
    return json(500, { error: "failed" });
  }
}
