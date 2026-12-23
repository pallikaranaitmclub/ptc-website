/**
 * Birthdays and wedding anniversaries: day and month only, never a year
 * (20261225090000_special_days.sql). Pure functions shared by My profile,
 * the admin screens and the fake backend.
 */
import { CLUB_TIME_ZONE } from "@/lib/datetime";

export type MonthDay = { month: number; day: number };
export type SpecialDays = { birthday: MonthDay | null; anniversary: MonthDay | null };
export type SpecialDayKind = "birthday" | "anniversary";
export type SpecialDaysErrors = Partial<Record<SpecialDayKind, string>>;

export const NO_SPECIAL_DAYS: SpecialDays = { birthday: null, anniversary: null };
export const KIND_LABELS: Record<SpecialDayKind, string> = { birthday: "Birthday", anniversary: "Wedding anniversary" };

export const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"] as const;
const DAYS_IN_MONTH = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

export const isMonthDay = (month: number, day: number): boolean =>
  Number.isInteger(month) && Number.isInteger(day) && month >= 1 && month <= 12 && day >= 1 && day <= DAYS_IN_MONTH[month - 1];

/** The four columns of public.member_special_days. */
export type SpecialDaysColumns = Record<`${SpecialDayKind}_${"month" | "day"}`, number | null>;

export function specialDaysFromColumns(r: SpecialDaysColumns | undefined): SpecialDays {
  const read = (month: number | null | undefined, day: number | null | undefined) => (month && day ? { month, day } : null);
  return { birthday: read(r?.birthday_month, r?.birthday_day), anniversary: read(r?.anniversary_month, r?.anniversary_day) };
}

export const specialDaysToColumns = (d: SpecialDays): SpecialDaysColumns => ({
  birthday_month: d.birthday?.month ?? null,
  birthday_day: d.birthday?.day ?? null,
  anniversary_month: d.anniversary?.month ?? null,
  anniversary_day: d.anniversary?.day ?? null,
});

/** site_settings key: where the morning alert goes (a string, never public); blank or missing means off. */
export const ALERT_EMAIL_KEY = "special_days.alert_email";

/** "14 March" */
export const formatMonthDay = (d: MonthDay): string => `${d.day} ${MONTHS[d.month - 1]}`;

export const DATE_PROBLEMS = {
  half: "Choose both the day and the month, or leave both blank.",
  impossible: "That date does not exist. Please check the day and the month.",
} as const;

/** Reads <kind>_day and <kind>_month from a form; both blank means none. */
export function parseSpecialDays(fd: FormData): { ok: true; value: SpecialDays } | { ok: false; fieldErrors: SpecialDaysErrors } {
  const value: SpecialDays = { birthday: null, anniversary: null };
  const fieldErrors: SpecialDaysErrors = {};
  for (const kind of ["birthday", "anniversary"] as const) {
    const read = (part: string) => {
      const v = fd.get(`${kind}_${part}`);
      return typeof v === "string" ? v.trim() : "";
    };
    const day = read("day");
    const month = read("month");
    if (!day && !month) continue;
    if (!day || !month) fieldErrors[kind] = DATE_PROBLEMS.half;
    else if (!/^\d{1,2}$/.test(day) || !/^\d{1,2}$/.test(month) || !isMonthDay(Number(month), Number(day))) fieldErrors[kind] = DATE_PROBLEMS.impossible;
    else value[kind] = { month: Number(month), day: Number(day) };
  }
  return Object.keys(fieldErrors).length > 0 ? { ok: false, fieldErrors } : { ok: true, value };
}

/** The India calendar date of an instant, YYYY-MM-DD. */
export const indiaDate = (now: Date): string => new Intl.DateTimeFormat("en-CA", { timeZone: CLUB_TIME_ZONE, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);

export function addDays(ymd: string, days: number): string {
  const d = new Date(`${ymd}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** As private.special_days_on: 29 February falls on 28 February in a year without one. */
export function fallsOn(d: MonthDay, ymd: string): boolean {
  const [, month, day] = ymd.split("-").map(Number);
  if (d.month === month && d.day === day) return true;
  return d.month === 2 && d.day === 29 && month === 2 && day === 28 && addDays(ymd, 1).endsWith("-03-01");
}

export type SpecialDayEntry = { name: string; kind: SpecialDayKind; date: string; phone: string | null };
export type SpecialDaysPerson = SpecialDays & { fullName: string; phone: string | null };

/** Everyone whose day falls on one of `days` dates from `from`: by date, birthdays first, then by name. */
export function entriesBetween(people: readonly SpecialDaysPerson[], from: string, days: number): SpecialDayEntry[] {
  const sorted = [...people].sort((a, b) => a.fullName.localeCompare(b.fullName));
  return Array.from({ length: days }, (_, i) => addDays(from, i)).flatMap((date) =>
    (["birthday", "anniversary"] as const).flatMap((kind) =>
      sorted.flatMap((p) => {
        const d = p[kind];
        return d && fallsOn(d, date) ? [{ name: p.fullName, kind, date, phone: p.phone }] : [];
      }),
    ),
  );
}
