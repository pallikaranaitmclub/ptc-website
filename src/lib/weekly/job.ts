/**
 * One run of the weekly announcement job (called once a day by the cron
 * route). Order: settings, then the master switch, then today's plan (every
 * website meeting within 7 days; retries of earlier messages included), then
 * for each email: claim that one person, send, mark. The claim is written
 * before the email goes, so a second run (or two at once) never sends a
 * copy; a failed send is marked failed and a later run retries it. The run
 * stops starting new sends after its time budget (the route may run 60
 * seconds), so it always records itself; people not reached are not claimed
 * and the next run sends theirs. Every run leaves one row in
 * weekly_email_runs. Logs and runs hold counts and short codes only, never
 * names or addresses.
 */
import type { FormLogger } from "@/lib/forms/log";
import type { MailTransport } from "@/lib/forms/mail";
import { weeklyEmail } from "./messages";
import { planWeekly } from "./planner";
import { isCode, type WeeklyJobStore, type WeeklyRun } from "./store";

export type WeeklyJobDeps = {
  now: Date;
  store: WeeklyJobStore;
  /** null when RESEND_API_KEY is missing. */
  mail: MailTransport | null;
  /** WEEKLY_FROM_EMAIL, or null. */
  from: string | null;
  /** The site's origin for links, or null when it is not set. */
  siteUrl: string | null;
  /** The club's venue line (the meeting's own venue wins). */
  venue: string;
  log: FormLogger;
  /** Pause between two sends: Resend's default limit is 2 requests a second. */
  pauseMs?: number;
  sleep?: (ms: number) => Promise<void>;
  /** No new send starts after this many ms from the run's start (default 40 s). */
  budgetMs?: number;
  /** Milliseconds, for the time budget (default Date.now). */
  clock?: () => number;
};

export const DEFAULT_PAUSE_MS = 600;
/** The route may run 60 seconds; one send can take up to 10 s plus two short database calls. */
export const DEFAULT_BUDGET_MS = 40_000;
const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** A send failure as a short code: resend_<status>, timeout or network. Never the error's text. */
export function sendErrorCode(e: unknown): string {
  const err = e instanceof Error ? e : null;
  if (err && (err.name === "TimeoutError" || err.name === "AbortError")) return "timeout";
  const status = err ? /^Resend answered (\d{3})$/.exec(err.message) : null;
  return status ? `resend_${status[1]}` : "network";
}

const storeCode = (e: unknown, fallback: string) => {
  const code = (e as { code?: unknown } | null)?.code;
  return isCode(code) ? code : fallback;
};

export async function runWeeklyJob(deps: WeeklyJobDeps): Promise<WeeklyRun> {
  const { store, log } = deps;
  const clock = deps.clock ?? Date.now;
  const started = clock();
  const finish = async (run: WeeklyRun): Promise<WeeklyRun> => {
    try {
      await store.recordRun(run);
    } catch (e) {
      log("error", "weekly_record_failed", { code: storeCode(e, "record_failed") });
    }
    log(run.outcome === "failed" || run.outcome === "some_failed" ? "error" : run.outcome === "partial" ? "warn" : "info", "weekly_run", {
      outcome: run.outcome,
      kind: run.message ?? undefined,
      sent: run.sent,
      failed: run.failed,
      code: run.codes.join(",") || undefined,
    });
    return run;
  };
  const empty = { meetingNumber: null, message: null, sent: 0, failed: 0, codes: [] };

  if (!deps.mail || !deps.from || !deps.siteUrl) return finish({ outcome: "not_configured", ...empty });

  let state;
  try {
    state = await store.state();
  } catch (e) {
    log("error", "weekly_state_failed", { code: storeCode(e, "state_failed") });
    return finish({ outcome: "failed", ...empty, codes: ["state_failed"] });
  }
  if (!state.enabled) return finish({ outcome: "off", ...empty });

  const plan = planWeekly({ now: deps.now, meetings: state.meetings, slots: state.slots, people: state.people, log: state.log });
  // The run row names the first message with someone due (else today's message of the first meeting); counts cover them all.
  const head = plan.items.find((i) => i.due.length > 0) ?? plan.items[0];
  const base = { meetingNumber: head?.meeting.number ?? null, message: head?.message ?? null };
  if (!plan.items.some((i) => i.due.length > 0)) return finish({ outcome: "nothing_due", ...base, sent: 0, failed: 0, codes: [] });

  const codes = new Set<string>();
  let sent = 0;
  let failed = 0;
  let outOfTime = false;
  let claimFailed = false;
  let attempted = 0;
  send: for (const item of plan.items) {
    const { meeting, message } = item;
    const ctx = { meeting, slots: state.slots.filter((s) => s.meetingId === meeting.id), venue: deps.venue, siteUrl: deps.siteUrl, now: deps.now };
    for (const { personId } of item.due) {
      const person = state.people.find((p) => p.id === personId);
      if (!person?.email) continue;
      if (clock() - started >= (deps.budgetMs ?? DEFAULT_BUDGET_MS)) {
        outOfTime = true;
        break send;
      }
      let claimed: string[];
      try {
        claimed = await store.claim(meeting.id, message, [personId]);
      } catch (e) {
        log("error", "weekly_claim_failed", { code: storeCode(e, "claim_failed") });
        claimFailed = true;
        break send;
      }
      if (!claimed.includes(personId)) continue; // another run has it, or it was sent meanwhile
      if (attempted > 0) await (deps.sleep ?? wait)(deps.pauseMs ?? DEFAULT_PAUSE_MS);
      attempted += 1;
      const email = weeklyEmail(message, ctx, person);
      let code: string | null = null;
      try {
        await deps.mail.send({ from: deps.from, to: person.email, subject: email.subject, text: email.text });
        sent += 1;
      } catch (e) {
        code = sendErrorCode(e);
        failed += 1;
        codes.add(code);
      }
      try {
        await store.mark(meeting.id, message, personId, code === null, code);
      } catch (e) {
        log("error", "weekly_mark_failed", { code: storeCode(e, "mark_failed") });
      }
    }
  }
  const runCodes = [...(claimFailed ? ["claim_failed"] : []), ...(outOfTime ? ["out_of_time"] : []), ...codes];
  const outcome = claimFailed ? (sent + failed === 0 ? "failed" : "some_failed") : failed > 0 ? "some_failed" : outOfTime ? "partial" : "ok";
  return finish({ outcome, ...base, sent, failed, codes: runCodes.slice(0, 10) });
}
