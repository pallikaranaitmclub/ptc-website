import type { Meeting } from "./types";

const TWO_HOURS = 2 * 3600_000;
const ends = (m: Meeting) => (m.endsAt ? Date.parse(m.endsAt) : Date.parse(m.startsAt) + TWO_HOURS);

/** The soonest meeting that has not ended and passes the filter, or null. */
export function nextMeeting(list: readonly Meeting[], now: number, filter: (m: Meeting) => boolean = () => true): Meeting | null {
  return list.filter((m) => filter(m) && ends(m) > now).sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt))[0] ?? null;
}

/** Upcoming meetings first (soonest first), then past ones (newest first). */
export function upcomingThenPast(list: readonly Meeting[], now: number): { upcoming: Meeting[]; past: Meeting[] } {
  const upcoming = list.filter((m) => ends(m) > now).sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt));
  const past = list.filter((m) => ends(m) <= now).sort((a, b) => Date.parse(b.startsAt) - Date.parse(a.startsAt));
  return { upcoming, past };
}
