/**
 * Visit dates and the calendar file for a guest visit.
 * India has no daylight saving, so India time is always UTC+5:30.
 */

const INDIA_OFFSET_MINUTES = 330;
const DAY_MS = 24 * 60 * 60 * 1000;

/** "4:00 PM" -> minutes after midnight (960). Throws on anything else. */
export function parseClockTime(label: string): number {
  const match = /^(\d{1,2}):(\d{2}) (AM|PM)$/.exec(label.trim());
  if (!match) throw new Error(`Expected a time like "4:00 PM", got "${label}"`);
  const hour12 = Number(match[1]);
  const minute = Number(match[2]);
  if (hour12 < 1 || hour12 > 12 || minute > 59) throw new Error(`Not a clock time: "${label}"`);
  const hour = (hour12 % 12) + (match[3] === "PM" ? 12 : 0);
  return hour * 60 + minute;
}

function ymd(date: Date): string {
  return date.toISOString().slice(0, 10);
}

/** The India calendar date (YYYY-MM-DD) at an instant. */
export function indiaDate(now: Date): string {
  return ymd(new Date(now.getTime() + INDIA_OFFSET_MINUTES * 60_000));
}

/**
 * The next `count` Sundays as YYYY-MM-DD in India. Today counts if it is a
 * Sunday and the meeting (starting at `startTime` India time) has not begun.
 */
export function upcomingSundays(now: Date, startTime: string, count = 6): string[] {
  const india = new Date(now.getTime() + INDIA_OFFSET_MINUTES * 60_000);
  const minutesNow = india.getUTCHours() * 60 + india.getUTCMinutes();
  const today = Date.UTC(india.getUTCFullYear(), india.getUTCMonth(), india.getUTCDate());
  const weekday = india.getUTCDay();
  let daysAhead = (7 - weekday) % 7;
  if (daysAhead === 0 && minutesNow >= parseClockTime(startTime)) daysAhead = 7;
  const first = today + daysAhead * DAY_MS;
  return Array.from({ length: count }, (_, i) => ymd(new Date(first + i * 7 * DAY_MS)));
}

const CALENDAR_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** True for a real calendar date written YYYY-MM-DD that falls on a Sunday. */
export function isSunday(date: string): boolean {
  const match = CALENDAR_DATE.exec(date);
  if (!match) return false;
  const d = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
  return ymd(d) === date && d.getUTCDay() === 0;
}

/** The UTC instant of an India local time on an India calendar date. */
export function indiaTimeToUtc(date: string, time: string): Date {
  const match = CALENDAR_DATE.exec(date);
  if (!match) throw new Error(`Expected YYYY-MM-DD, got "${date}"`);
  const midnightUtc = Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  return new Date(midnightUtc + (parseClockTime(time) - INDIA_OFFSET_MINUTES) * 60_000);
}

function icsStamp(date: Date): string {
  return date.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
}

/** Escape a text value for iCalendar (RFC 5545, 3.3.11). */
function icsText(value: string): string {
  return value.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
}

/** Fold lines longer than 75 octets (RFC 5545, 3.1). */
function fold(line: string): string {
  const bytes = new TextEncoder().encode(line);
  if (bytes.length <= 75) return line;
  const parts: string[] = [];
  let current = "";
  let size = 0;
  for (const ch of line) {
    const n = new TextEncoder().encode(ch).length;
    const limit = parts.length === 0 ? 75 : 74;
    if (size + n > limit) {
      parts.push(current);
      current = "";
      size = 0;
    }
    current += ch;
    size += n;
  }
  parts.push(current);
  return parts.join("\r\n ");
}

export type VisitCalendarInput = {
  /** Sunday as YYYY-MM-DD (India). */
  date: string;
  clubName: string;
  startTime: string;
  endTime: string;
  arriveBy: string;
  venueName: string;
  address: string;
  /** When the file was made. */
  stamp: Date;
};

export type EventCalendarInput = {
  uid: string;
  /** Who made the file, for PRODID. */
  prodName: string;
  summary: string;
  location: string;
  description: string;
  start: Date;
  end: Date;
  /** When the file was made. */
  stamp: Date;
};

/** An .ics file with one event (RFC 5545), shared by /visit and /100. */
export function buildEventIcs(input: EventCalendarInput): string {
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    `PRODID:-//${icsText(input.prodName)}//Website//EN`,
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "BEGIN:VEVENT",
    `UID:${input.uid}`,
    `DTSTAMP:${icsStamp(input.stamp)}`,
    `DTSTART:${icsStamp(input.start)}`,
    `DTEND:${icsStamp(input.end)}`,
    `SUMMARY:${icsText(input.summary)}`,
    `LOCATION:${icsText(input.location)}`,
    `DESCRIPTION:${icsText(input.description)}`,
    "END:VEVENT",
    "END:VCALENDAR",
  ];
  return lines.map(fold).join("\r\n") + "\r\n";
}

/** An .ics file for a guest visit on one Sunday. */
export function buildVisitIcs(input: VisitCalendarInput): string {
  return buildEventIcs({
    uid: `guest-visit-${input.date}@pallikaranai-toastmasters-club`,
    prodName: input.clubName,
    summary: `${input.clubName} meeting (guest visit)`,
    location: `${input.venueName}, ${input.address}`,
    description: `Please arrive by ${input.arriveBy}. The meeting runs ${input.startTime} to ${input.endTime} India time.`,
    start: indiaTimeToUtc(input.date, input.startTime),
    end: indiaTimeToUtc(input.date, input.endTime),
    stamp: input.stamp,
  });
}
