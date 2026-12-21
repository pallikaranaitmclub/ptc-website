import { firstName } from "@/lib/forms/fields";
import { FILLER_LABELS, FILLER_WORDS, RESULT_LABELS, TIMER_KIND_LABELS, type AhRow, type CheckInOutcome, type TimerKind, type TimerResult, type TimerRow } from "./types";

/**
 * Pure rules of the meeting-day tools, shared by the screens, the server and
 * the fake database. They match 20261222090000_meeting_day.sql
 * (private.timer_result, private.timer_defaults).
 */

/** Seconds of grace each side of the limits (club custom, as contests). */
export const GRACE_SECONDS = 30;

/** Default green, yellow and red limits in seconds per kind (spec table). */
export const TIMER_DEFAULTS: Record<TimerKind, readonly [number, number, number]> = {
  ice_breaker: [240, 300, 360],
  speech: [300, 360, 420],
  educational: [900, 1050, 1200],
  evaluator: [120, 150, 180],
  table_topics: [60, 90, 120],
  general_evaluator: [240, 300, 360],
};

/** The longest limit and time the doors take: 60 and 120 minutes. */
export const MAX_LIMIT_SECONDS = 3600;
export const MAX_DURATION_SECONDS = 7200;

/** Under below green less the grace, Over above red plus the grace, else Within. */
export function timerResult(durationSeconds: number | null, greenSeconds: number, redSeconds: number): TimerResult | null {
  if (durationSeconds === null) return null;
  if (durationSeconds < greenSeconds - GRACE_SECONDS) return "under";
  if (durationSeconds > redSeconds + GRACE_SECONDS) return "over";
  return "within";
}

/** "m:ss" (or whole minutes "m") as seconds, up to 120 minutes; null when it is not one. */
export function parseMmSs(text: string): number | null {
  const v = text.trim();
  let seconds: number;
  const mmss = /^(\d{1,3}):([0-5]\d)$/.exec(v);
  if (mmss) seconds = Number(mmss[1]) * 60 + Number(mmss[2]);
  else if (/^\d{1,3}$/.test(v)) seconds = Number(v) * 60;
  else return null;
  return seconds <= MAX_DURATION_SECONDS ? seconds : null;
}

/** Seconds as m:ss. */
export function formatMmSs(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

export type TimerColour = "none" | "green" | "yellow" | "red";

/** The card the Timer raises after this many seconds. */
export function timerColour(elapsedSeconds: number, limits: { green: number; yellow: number; red: number }): TimerColour {
  if (elapsedSeconds >= limits.red) return "red";
  if (elapsedSeconds >= limits.yellow) return "yellow";
  if (elapsedSeconds >= limits.green) return "green";
  return "none";
}

/** What a guest sees after checking in. */
export function checkInMessage(outcome: CheckInOutcome, fullName: string): string {
  const name = firstName(fullName);
  switch (outcome) {
    case "came":
      return `Welcome, ${name}. You're checked in. Thank you for registering.`;
    case "came_again":
      return `Welcome back, ${name}. You're checked in.`;
    case "new":
      return `Welcome, ${name}. You're checked in. Enjoy the meeting.`;
    case "already":
      return "You're already checked in.";
  }
}

/** The Timer's report for the meeting's WhatsApp group: timed rows only, in running order. */
export function timerWhatsappText(meetingNumber: number, rows: readonly TimerRow[]): string {
  const timed = rows.filter((r) => r.durationSeconds !== null);
  const head = `Timer's report, Meeting #${meetingNumber}`;
  if (timed.length === 0) return `${head}\n\nNo times yet.`;
  const lines = timed.map((r, i) => {
    const result = r.result ?? timerResult(r.durationSeconds, r.greenSeconds, r.redSeconds);
    return `${i + 1}. ${r.name} (${TIMER_KIND_LABELS[r.kind]}): ${formatMmSs(r.durationSeconds!)}${result ? `, ${RESULT_LABELS[result]}` : ""}`;
  });
  return [head, "", ...lines, "", `Under: below green less ${GRACE_SECONDS} seconds. Over: above red plus ${GRACE_SECONDS} seconds.`].join("\n");
}

/** The words a row used, as "Ah 3, Um 2" in the sheet's order. */
export function fillerBreakdown(counts: AhRow["counts"]): string {
  return FILLER_WORDS.filter((w) => counts[w] > 0)
    .map((w) => `${FILLER_LABELS[w]} ${counts[w]}`)
    .join(", ");
}

/** The Ah-Counter's report: each speaker's total and words, then the club total. */
export function ahWhatsappText(meetingNumber: number, rows: readonly AhRow[]): string {
  const lines = rows.map((r) => {
    const words = fillerBreakdown(r.counts);
    return `${r.name}: ${r.counts.total}${words ? ` (${words})` : ""}`;
  });
  const total = rows.reduce((sum, r) => sum + r.counts.total, 0);
  return [`Ah-Counter's report, Meeting #${meetingNumber}`, "", ...(lines.length ? lines : ["No speakers yet."]), "", `Club total: ${total}`].join("\n");
}
