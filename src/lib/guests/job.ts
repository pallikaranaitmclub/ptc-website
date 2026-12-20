/**
 * One run of the guest email job, called by the daily cron route after the
 * weekly emails (src/app/api/cron/weekly/route.ts). The same order and
 * guarantees as src/lib/weekly/job.ts: settings, then the guest switch, then
 * today's plan, then for each email: claim, send, mark. The claim is
 * written before the email goes, so a second run never sends a copy; a
 * failed send is marked failed and a later run retries it while it still
 * matters. No new send starts after the time budget, and every run leaves
 * one row in guest_email_runs (counts and short codes only).
 */
import type { FormLogger } from "@/lib/forms/log";
import type { MailTransport } from "@/lib/forms/mail";
import { DEFAULT_BUDGET_MS, DEFAULT_PAUSE_MS, sendErrorCode } from "@/lib/weekly/job";
import { rateUrlForRoom } from "@/lib/feedback/links";
import { isCode } from "@/lib/weekly/store";
import { guestEmail, type GuestContext } from "./messages";
import { planGuestEmails } from "./planner";
import type { GuestJobStore, GuestRun } from "./store";

export type GuestJobDeps = {
  now: Date;
  store: GuestJobStore;
  /** null when RESEND_API_KEY is missing. */
  mail: MailTransport | null;
  /** WEEKLY_FROM_EMAIL (the same sender as the weekly emails), or null. */
  from: string | null;
  /** The site's origin for links, or null when it is not set. */
  siteUrl: string | null;
  /** The club's details from the site settings. */
  club: GuestContext["club"];
  log: FormLogger;
  pauseMs?: number;
  sleep?: (ms: number) => Promise<void>;
  /** No new send starts after this many ms from the run's start (default 40 s). */
  budgetMs?: number;
  clock?: () => number;
};

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

const storeCode = (e: unknown, fallback: string) => {
  const code = (e as { code?: unknown } | null)?.code;
  return isCode(code) ? code : fallback;
};

export async function runGuestJob(deps: GuestJobDeps): Promise<GuestRun> {
  const { store, log } = deps;
  const clock = deps.clock ?? Date.now;
  const started = clock();
  const finish = async (run: GuestRun): Promise<GuestRun> => {
    try {
      await store.recordRun(run);
    } catch (e) {
      log("error", "guest_record_failed", { code: storeCode(e, "record_failed") });
    }
    log(run.outcome === "failed" || run.outcome === "some_failed" ? "error" : run.outcome === "partial" ? "warn" : "info", "guest_run", {
      outcome: run.outcome,
      sent: run.sent,
      failed: run.failed,
      code: run.codes.join(",") || undefined,
    });
    return run;
  };
  const empty = { sent: 0, failed: 0, codes: [] };

  if (!deps.mail || !deps.from || !deps.siteUrl) return finish({ outcome: "not_configured", ...empty });
  // The weekly emails may have used the whole shared budget: stop before any door call.
  const budgetMs = deps.budgetMs ?? DEFAULT_BUDGET_MS;
  if (budgetMs <= 0) return finish({ outcome: "partial", ...empty, codes: ["out_of_time"] });

  let state;
  try {
    state = await store.state();
  } catch (e) {
    log("error", "guest_state_failed", { code: storeCode(e, "state_failed") });
    return finish({ outcome: "failed", ...empty, codes: ["state_failed"] });
  }
  if (!state.enabled) return finish({ outcome: "off", ...empty });

  const due = planGuestEmails({ now: deps.now, startTime: deps.club.startTime, registrations: state.registrations, log: state.log });
  if (due.length === 0) return finish({ outcome: "nothing_due", ...empty });

  const ctx: GuestContext = { siteUrl: deps.siteUrl, club: deps.club, now: deps.now };
  const codes = new Set<string>();
  let sent = 0;
  let failed = 0;
  let outOfTime = false;
  let claimFailed = false;
  let attempted = 0;
  for (const { registrationId, message } of due) {
    const reg = state.registrations.find((r) => r.id === registrationId);
    if (!reg?.email) continue;
    if (clock() - started >= budgetMs) {
      outOfTime = true;
      break;
    }
    let claimed: boolean;
    try {
      claimed = await store.claim(registrationId, message);
    } catch (e) {
      log("error", "guest_claim_failed", { code: storeCode(e, "claim_failed") });
      claimFailed = true;
      break;
    }
    if (!claimed) continue; // another run has it, or it was sent meanwhile
    if (attempted > 0) await (deps.sleep ?? wait)(deps.pauseMs ?? DEFAULT_PAUSE_MS);
    attempted += 1;
    // The thank-you asks how it went: the room of the meeting they came to, while it takes ratings.
    const email = guestEmail(message, ctx, { ...reg, rateUrl: rateUrlForRoom(reg.roomCode, reg.cameOn, deps.now, deps.siteUrl) });
    let code: string | null = null;
    try {
      await deps.mail.send({ from: deps.from, to: reg.email, subject: email.subject, text: email.text });
      sent += 1;
    } catch (e) {
      code = sendErrorCode(e);
      failed += 1;
      codes.add(code);
    }
    try {
      await store.mark(registrationId, message, code === null, code);
    } catch (e) {
      log("error", "guest_mark_failed", { code: storeCode(e, "mark_failed") });
    }
  }
  const runCodes = [...(claimFailed ? ["claim_failed"] : []), ...(outOfTime ? ["out_of_time"] : []), ...codes];
  const outcome = claimFailed ? (sent + failed === 0 ? "failed" : "some_failed") : failed > 0 ? "some_failed" : outOfTime ? "partial" : "ok";
  return finish({ outcome, sent, failed, codes: runCodes.slice(0, 10) });
}
