/**
 * Admins type meeting dates and times in India time; the database stores UTC.
 * India has no daylight saving, so the offset is always +05:30.
 */

const OFFSET_MS = (5 * 60 + 30) * 60 * 1000;

/** "2026-12-20" and "16:00" in India -> "2026-12-20T10:30:00.000Z"; null when not a real date or time. */
export function indiaToUtc(date: string, time: string): string | null {
  const d = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  const t = /^(\d{2}):(\d{2})$/.exec(time);
  if (!d || !t) return null;
  const [y, mo, da, h, mi] = [Number(d[1]), Number(d[2]), Number(d[3]), Number(t[1]), Number(t[2])];
  if (h > 23 || mi > 59) return null;
  const local = Date.UTC(y, mo - 1, da, h, mi);
  const check = new Date(local);
  if (check.getUTCFullYear() !== y || check.getUTCMonth() !== mo - 1 || check.getUTCDate() !== da) return null;
  return new Date(local - OFFSET_MS).toISOString();
}

/** Any timestamp -> the India date (YYYY-MM-DD) and 24 hour time (HH:MM), for the edit form. */
export function utcToIndia(value: string): { date: string; time: string } {
  const ms = Date.parse(value);
  if (Number.isNaN(ms)) throw new Error(`Not a timestamp: "${value}"`);
  const iso = new Date(ms + OFFSET_MS).toISOString();
  return { date: iso.slice(0, 10), time: iso.slice(11, 16) };
}
