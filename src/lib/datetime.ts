/**
 * The one place dates are formatted for display.
 * Data stores instants as ISO 8601 UTC strings (ending in "Z"); visitors see
 * them in India time, whatever timezone the server or browser runs in.
 */

export const CLUB_TIME_ZONE = "Asia/Kolkata";

const ISO_UTC = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?Z$/;

export type DateFormat = "date" | "shortDate" | "time" | "weekday";

const formatters = {
  date: new Intl.DateTimeFormat("en-GB", {
    timeZone: CLUB_TIME_ZONE,
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  }),
  shortDate: new Intl.DateTimeFormat("en-GB", {
    timeZone: CLUB_TIME_ZONE,
    day: "numeric",
    month: "short",
    year: "numeric",
  }),
  time: new Intl.DateTimeFormat("en-US", {
    timeZone: CLUB_TIME_ZONE,
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  }),
  weekday: new Intl.DateTimeFormat("en-GB", { timeZone: CLUB_TIME_ZONE, weekday: "long" }),
} satisfies Record<DateFormat, Intl.DateTimeFormat>;

export function parseIsoUtc(iso: string): Date {
  if (!ISO_UTC.test(iso)) {
    throw new Error(`Expected an ISO 8601 UTC instant like 2026-12-06T10:30:00Z, got "${iso}"`);
  }
  return new Date(iso);
}

function formatOne(iso: string, format: DateFormat): string {
  const parts = formatters[format].formatToParts(parseIsoUtc(iso));
  const get = (type: Intl.DateTimeFormatPartTypes) => parts.find((p) => p.type === type)?.value ?? "";
  switch (format) {
    case "date":
      return `${get("weekday")}, ${get("day")} ${get("month")} ${get("year")}`;
    case "shortDate":
      return `${get("day")} ${get("month")} ${get("year")}`;
    case "time":
      return `${get("hour")}:${get("minute")} ${get("dayPeriod").toUpperCase()}`;
    case "weekday":
      return get("weekday");
  }
}

/**
 * Format an ISO UTC instant in India time.
 * Pass `endIso` to get a range such as "4:00 PM to 6:00 PM".
 */
export function formatInIndia(iso: string, format: DateFormat, endIso?: string): string {
  const start = formatOne(iso, format);
  return endIso === undefined ? start : `${start} to ${formatOne(endIso, format)}`;
}

const CALENDAR_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

const calendarFormatters = {
  full: new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", weekday: "long", day: "numeric", month: "long", year: "numeric" }),
  dayMonthYear: new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", day: "numeric", month: "long", year: "numeric" }),
  monthYear: new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", month: "long", year: "numeric" }),
};

/**
 * Format a calendar date (YYYY-MM-DD, already a date in India) such as a
 * charter date or an event day with no announced time.
 */
export function formatCalendarDate(ymd: string, format: keyof typeof calendarFormatters = "full"): string {
  const match = CALENDAR_DATE.exec(ymd);
  if (!match) throw new Error(`Expected a calendar date as YYYY-MM-DD, got "${ymd}"`);
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]), 12));
  const parts = calendarFormatters[format].formatToParts(date);
  const get = (type: Intl.DateTimeFormatPartTypes) => parts.find((p) => p.type === type)?.value ?? "";
  if (format === "monthYear") return `${get("month")} ${get("year")}`;
  if (format === "dayMonthYear") return `${get("day")} ${get("month")} ${get("year")}`;
  return `${get("weekday")}, ${get("day")} ${get("month")} ${get("year")}`;
}
