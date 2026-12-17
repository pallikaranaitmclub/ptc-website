/**
 * The guard of /api/cron/weekly. Vercel cron calls the route with GET and
 * "Authorization: Bearer <CRON_SECRET>" (https://vercel.com/docs/cron-jobs/manage-cron-jobs).
 * Without CRON_SECRET every call is refused (503); a wrong or missing header
 * is 401. The comparison takes the same time whatever the header holds. The
 * answer carries the outcome and counts only.
 */
import { createHash, timingSafeEqual } from "node:crypto";
import type { WeeklyRun } from "./store";

const digest = (text: string) => createHash("sha256").update(text, "utf8").digest();

/** Constant-time check of the header against "Bearer <secret>" (hashes first, so lengths never leak). */
export function cronAuthorized(header: string | null, secret: string): boolean {
  if (!header) return false;
  return timingSafeEqual(digest(header), digest(`Bearer ${secret}`));
}

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });

export async function handleWeeklyCron(request: Request, config: { cronSecret: string | null }, run: () => Promise<WeeklyRun>): Promise<Response> {
  if (!config.cronSecret) return json(503, { error: "not_configured" });
  if (!cronAuthorized(request.headers.get("authorization"), config.cronSecret)) return json(401, { error: "unauthorized" });
  try {
    const r = await run();
    return json(200, { outcome: r.outcome, sent: r.sent, failed: r.failed, codes: r.codes });
  } catch {
    return json(500, { error: "failed" });
  }
}
