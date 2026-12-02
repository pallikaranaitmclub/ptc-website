/**
 * Which part of the celebration page to show, and the countdown, from the
 * time now. Pure functions on milliseconds so the server (cached render)
 * and the browser (its own clock) always agree.
 */

export type CelebrationPhase = "before" | "during" | "after";

export type Countdown = { days: number; hours: number; minutes: number };

const MINUTE = 60_000;

/** before: until the start; during: start up to the end; after: from the end. */
export function phaseAt(nowMs: number, startsAtMs: number, endsAtMs: number): CelebrationPhase {
  if (nowMs < startsAtMs) return "before";
  if (nowMs < endsAtMs) return "during";
  return "after";
}

/** Whole minutes since 1970. Changes exactly when a clock minute ends. */
export function minuteIndex(nowMs: number): number {
  return Math.floor(nowMs / MINUTE);
}

/**
 * Days, hours and minutes left until the start. Part minutes round up, so
 * the countdown reads 0 only when the meeting begins.
 */
export function countdownAt(nowMs: number, startsAtMs: number): Countdown {
  const total = Math.max(0, Math.ceil((startsAtMs - nowMs) / MINUTE));
  return { days: Math.floor(total / 1440), hours: Math.floor((total % 1440) / 60), minutes: total % 60 };
}

/** Milliseconds until the next whole clock minute. */
export function msToNextMinute(nowMs: number): number {
  return MINUTE - (nowMs % MINUTE);
}
