/**
 * Words about when the 100th Milestone Meeting runs. They come from the
 * meeting's own start and end, never from the weekly schedule, because this
 * meeting can keep its own hours (3:45 PM to 6:00 PM, club decision 7 Dec 2026).
 * The home page's Next meeting card uses the same arrive-by rule.
 */
import type { Celebration } from "@/lib/content/types";
import { formatInIndia } from "@/lib/datetime";
import { parseClockTime } from "@/lib/forms/visit-dates";

const INDIA_OFFSET_MINUTES = 330;

/** A no-break space keeps "3:45 PM" on one line. */
function keepTogether(label: string): string {
  return label.replace(/ (AM|PM)/g, " $1");
}

/** "3:45 PM to 6:00 PM" and "6:00 PM", from the meeting's own times. */
export function celebrationTimeLabels(c: Pick<Celebration, "startsAt" | "endsAt">): { range: string; end: string } {
  return {
    range: keepTogether(formatInIndia(c.startsAt, "time", c.endsAt)),
    end: keepTogether(formatInIndia(c.endsAt, "time")),
  };
}

/** Minutes after midnight in India at an instant. */
function indiaMinuteOfDay(iso: string): number {
  const minutes = Math.floor(Date.parse(iso) / 60_000) + INDIA_OFFSET_MINUTES;
  return ((minutes % 1440) + 1440) % 1440;
}

/** The arrive-by label when it is earlier than a start (minutes after midnight); kept as written when it is not a clock time. */
function earlierThan(arriveBy: string, start: number | null): string | null {
  const label = arriveBy.trim();
  if (!label) return null;
  let arrive: number;
  try {
    arrive = parseClockTime(label);
  } catch {
    return label;
  }
  return start === null || arrive < start ? keepTogether(label) : null;
}

/**
 * The arrive-by time for one meeting, only when it is earlier than that
 * meeting's own start. Null when it is not, or when no time is set. A time
 * that cannot be read as a clock time is kept as written.
 */
export function arriveByForMeeting(arriveBy: string, startsAt: string): string | null {
  return earlierThan(arriveBy, indiaMinuteOfDay(startsAt));
}

/** The same rule against the weekly start time ("4:00 PM"), for when no meeting is posted. */
export function arriveByForSchedule(arriveBy: string, startTime: string): string | null {
  let start: number | null;
  try {
    start = parseClockTime(startTime.trim());
  } catch {
    start = null;
  }
  return earlierThan(arriveBy, start);
}

/** "Please arrive by 3:45 PM." only when that time is earlier than the meeting's start (see arriveByForMeeting). */
export function arriveByNote(arriveBy: string, startsAt: string): string | null {
  const label = arriveByForMeeting(arriveBy, startsAt);
  return label ? `Please arrive by ${label}.` : null;
}

/** The venue and time line of "What to expect" on /100. */
export function venueAndTimeLine(o: {
  weekday: string;
  venueName: string;
  arriveBy: string;
  startsAt: string;
  endsAt: string;
}): string {
  const line = `At our usual ${o.weekday} venue, ${o.venueName}, from ${celebrationTimeLabels(o).range}.`;
  const note = arriveByNote(o.arriveBy, o.startsAt);
  return note ? `${line} ${note}` : line;
}

/**
 * The "What to expect" line about the programme: names only what is still to
 * be announced, and points down the page once theme, agenda and chief guests
 * are all set.
 */
export function announcementLine(c: Pick<Celebration, "theme" | "agenda" | "chiefGuests">): string {
  const pending = [
    (c.theme.isPlaceholder || !c.theme.value?.trim()) && "theme",
    c.agenda.isPlaceholder && "agenda",
    c.chiefGuests.isPlaceholder && "chief guests",
  ].filter((x): x is string => Boolean(x));
  if (pending.length === 0) return "The theme, agenda and chief guests are below.";
  const list = pending.length === 1 ? pending[0] : `${pending.slice(0, -1).join(", ")} and ${pending[pending.length - 1]}`;
  return `The ${list} will be announced on this page.`;
}
