/**
 * The guest emails (spec "Guest invites and follow-up", migration
 * 20261220090000_guest_invites.sql): which emails today's run sends to
 * guests who gave an email. Pure functions; "now" is passed in. Days count
 * in India dates. The run is at 6:30 PM India time, after a Sunday meeting.
 *
 *   welcome:    the first run after registering, until the visit starts.
 *   reminder:   the day before the visit (or the day itself, before the
 *               start). Not in the same run as a welcome, which already
 *               says "see you tomorrow".
 *   thank_you:  1 to 6 days after the day the guest came, once an admin
 *               marked them Came (or Came again), only with the opt-in.
 *   come_again: 7 to 9 days after the day the guest came, only while the
 *               stage is Came (not Came again, not Joined), only with the
 *               opt-in.
 * Each window doubles as the time a failed send (or a row left "sending"
 * for more than 15 minutes) is retried. The send log makes sure nobody gets
 * the same email twice. A stopped registration gets nothing.
 */
import { indiaDate, indiaTimeToUtc } from "@/lib/forms/visit-dates";
import { isRetryable } from "@/lib/weekly/planner";

export type GuestMessage = "welcome" | "reminder" | "thank_you" | "come_again";
export const GUEST_MESSAGES: readonly GuestMessage[] = ["welcome", "reminder", "thank_you", "come_again"];

export type GuestStage = "registered" | "came" | "came_again" | "joined";
export const GUEST_STAGES: readonly GuestStage[] = ["registered", "came", "came_again", "joined"];

export type GuestJobRegistration = {
  id: string;
  fullName: string;
  email: string | null;
  /** YYYY-MM-DD (India) */
  visitDate: string;
  stage: GuestStage;
  /** YYYY-MM-DD (India), set with Came. */
  cameOn: string | null;
  /** Ticked "Email me about future meetings". */
  optedIn: boolean;
  /** Used the stop link (the job's door leaves these out already). */
  stopped?: boolean;
  /** The stop-link token; null in previews. */
  token: string | null;
};

/** updatedAt: ISO UTC, when the row was claimed or marked. */
export type GuestLogRow = { registrationId: string; message: GuestMessage; status: "sending" | "sent" | "failed"; updatedAt?: string };

export type GuestPlanInput = {
  now: Date;
  /** The meeting's start, e.g. "4:00 PM" (site settings). */
  startTime: string;
  registrations: readonly GuestJobRegistration[];
  log: readonly GuestLogRow[];
};

/** One email due now; retry: a failed (or stopped half way) send of it is in the log. */
export type GuestDue = { registrationId: string; message: GuestMessage; retry: boolean };

/** Days after the day the guest came: the thank-you, then the come-again nudge. */
export const FOLLOW_UP_DAYS: Record<"thank_you" | "come_again", { first: number; last: number }> = {
  thank_you: { first: 1, last: 6 },
  come_again: { first: 7, last: 9 },
};

const DAY_MS = 86_400_000;

/** Whole days from date a to date b (YYYY-MM-DD). */
export function daysBetween(a: string, b: string): number {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / DAY_MS);
}

/** Has an email, not stopped. */
export function canEmail(r: GuestJobRegistration): boolean {
  return !r.stopped && (r.email ?? "").trim() !== "";
}

/** The messages whose window today is in for this registration, before the send log. */
export function windowMessages(now: Date, startTime: string, r: GuestJobRegistration): GuestMessage[] {
  const today = indiaDate(now);
  const out: GuestMessage[] = [];
  const beforeVisit = now.getTime() < indiaTimeToUtc(r.visitDate, startTime).getTime();
  if (beforeVisit) {
    out.push("welcome");
    const d = daysBetween(today, r.visitDate);
    if (d === 0 || d === 1) out.push("reminder");
  }
  if (r.optedIn && r.cameOn) {
    const e = daysBetween(r.cameOn, today);
    const inWindow = (m: "thank_you" | "come_again") => e >= FOLLOW_UP_DAYS[m].first && e <= FOLLOW_UP_DAYS[m].last;
    if ((r.stage === "came" || r.stage === "came_again") && inWindow("thank_you")) out.push("thank_you");
    if (r.stage === "came" && inWindow("come_again")) out.push("come_again");
  }
  return out;
}

/** Today's guest emails, registration by registration in their order. */
export function planGuestEmails(input: GuestPlanInput): GuestDue[] {
  const due: GuestDue[] = [];
  for (const r of input.registrations) {
    if (!canEmail(r)) continue;
    const rowOf = (m: GuestMessage) => input.log.find((l) => l.registrationId === r.id && l.message === m);
    const mine: GuestDue[] = [];
    for (const message of windowMessages(input.now, input.startTime, r)) {
      const row = rowOf(message);
      if (row && !isRetryable(row, input.now)) continue;
      mine.push({ registrationId: r.id, message, retry: row !== undefined });
    }
    // The welcome says "see you tomorrow"; one email that evening is enough.
    const welcome = mine.some((d) => d.message === "welcome");
    due.push(...mine.filter((d) => !(welcome && d.message === "reminder")));
  }
  return due;
}
