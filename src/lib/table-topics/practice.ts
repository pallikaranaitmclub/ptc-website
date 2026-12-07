/**
 * Table Topics practice (/table-topics): the timing cards and topic picking.
 * Standard Toastmasters timing for a Table Topics answer of 1 to 2 minutes:
 * green card at 1:00, amber at 1:30, red at 2:00.
 */

export type Signal = "none" | "green" | "amber" | "red";

/** Seconds at which each card shows. */
export const SIGNAL_AT = { green: 60, amber: 90, red: 120 } as const;

/** Each card in words, so colour is never the only signal. */
export const SIGNAL_TEXT: Record<Signal, string> = {
  none: "No card yet",
  green: "Green: you may finish",
  amber: "Amber",
  red: "Red: wrap up now",
};

export function signalAt(seconds: number): Signal {
  if (seconds >= SIGNAL_AT.red) return "red";
  if (seconds >= SIGNAL_AT.amber) return "amber";
  if (seconds >= SIGNAL_AT.green) return "green";
  return "none";
}

/** 754 -> "12:34". */
export function formatElapsed(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/** The topic number in ?topic=N (1 to count), or null. */
export function topicNumberFrom(raw: string | string[] | undefined, count: number): number | null {
  const value = Array.isArray(raw) ? raw[0] : raw;
  if (!value || !/^[1-9]\d{0,3}$/.test(value)) return null;
  const n = Number(value);
  return n <= count ? n : null;
}

/** A random topic number from 1 to count, never `current` (when there is more than one). */
export function randomTopicNumber(count: number, current: number | null, random: () => number = Math.random): number {
  const pool = current !== null && count > 1 ? count - 1 : count;
  const pick = Math.min(pool - 1, Math.floor(random() * pool)) + 1;
  return current !== null && count > 1 && pick >= current ? pick + 1 : pick;
}

/** The random topic a page shows is picked again at most every minute (the public pages' cache life). */
export const TOPIC_CACHE_LIFE = { stale: 60, revalidate: 60, expire: 300 } as const;
