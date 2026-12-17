/**
 * The guard of /api/cron/weekly. Vercel cron calls the route with GET and
 * "Authorization: Bearer <CRON_SECRET>" (https://vercel.com/docs/cron-jobs/manage-cron-jobs).
 * Without CRON_SECRET every call is refused (503); a wrong or missing header
 * is 401. The comparison takes the same time whatever the header holds. The
 * answer carries the outcome and counts only. The same call then runs the
 * guest emails (src/lib/guests/job.ts); each job runs even when the other
 * fails.
 */
import { createHash, timingSafeEqual } from "node:crypto";
import type { GuestRun } from "@/lib/guests/store";
import type { WeeklyRun } from "./store";

const digest = (text: string) => createHash("sha256").update(text, "utf8").digest();

/** Constant-time check of the header against "Bearer <secret>" (hashes first, so lengths never leak). */
export function cronAuthorized(header: string | null, secret: string): boolean {
  if (!header) return false;
  return timingSafeEqual(digest(header), digest(`Bearer ${secret}`));
}

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });

export async function handleWeeklyCron(
  request: Request,
  config: { cronSecret: string | null },
  run: () => Promise<WeeklyRun>,
  runGuests?: () => Promise<GuestRun>,
): Promise<Response> {
  if (!config.cronSecret) return json(503, { error: "not_configured" });
  if (!cronAuthorized(request.headers.get("authorization"), config.cronSecret)) return json(401, { error: "unauthorized" });
  let weekly: WeeklyRun | null = null;
  try {
    weekly = await run();
  } catch {
    weekly = null;
  }
  let guest: { outcome: string; sent: number; failed: number; codes: string[] } | { error: "failed" } | undefined;
  if (runGuests) {
    try {
      const g = await runGuests();
      guest = { outcome: g.outcome, sent: g.sent, failed: g.failed, codes: g.codes };
    } catch {
      guest = { error: "failed" };
    }
  }
  if (!weekly) return json(500, { error: "failed", ...(guest ? { guest } : {}) });
  return json(200, { outcome: weekly.outcome, sent: weekly.sent, failed: weekly.failed, codes: weekly.codes, ...(guest ? { guest } : {}) });
}
