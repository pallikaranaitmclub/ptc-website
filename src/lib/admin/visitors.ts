import type { FakeSiteVisitRow } from "@/lib/forms/backend/fake";
import { indiaDate } from "@/lib/forms/visit-dates";
import { AdminError, type VisitorCount, type VisitorStats } from "./types";

/**
 * The /admin/visitors screen's ranges, labels and sums. The database sums in
 * admin_visitor_stats (20261218090000_visitor_stats.sql); computeVisitorStats
 * does the same for the fake store, and visitors.test.ts holds the two to the
 * same rows as supabase/tests/22_visitor_stats_test.sql.
 */

export const VISITOR_RANGES = [
  { id: "7d", label: "7 days", days: 7 },
  { id: "30d", label: "30 days", days: 30 },
  { id: "90d", label: "90 days", days: 90 },
  { id: "12m", label: "12 months", days: 365 },
] as const;

export type VisitorRange = (typeof VISITOR_RANGES)[number]["id"];

export const DEFAULT_RANGE: VisitorRange = "30d";

/** The longest range the database sums, in days (both ends included). */
export const MAX_RANGE_DAYS = 370;

export function parseRange(value: string | undefined): VisitorRange {
  return VISITOR_RANGES.find((r) => r.id === value)?.id ?? DEFAULT_RANGE;
}

function addDays(ymd: string, days: number): string {
  return new Date(Date.parse(`${ymd}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
}

/** The India dates of a range: from `days - 1` days ago to today, both included. */
export function rangeDates(range: VisitorRange, now: Date): { from: string; to: string } {
  const days = VISITOR_RANGES.find((r) => r.id === range)!.days;
  const to = indiaDate(now);
  return { from: addDays(to, -(days - 1)), to };
}

/** Throws AdminError invalid (range) as the database does (PT400). */
export function checkRange(from: string, to: string): void {
  const ok = /^\d{4}-\d{2}-\d{2}$/;
  if (!ok.test(from) || !ok.test(to) || to < from || (Date.parse(to) - Date.parse(from)) / 86_400_000 > MAX_RANGE_DAYS - 1) {
    throw new AdminError("invalid", "range");
  }
}

const SOURCE_LABELS: Record<string, string> = {
  whatsapp: "WhatsApp",
  google: "Google",
  linkedin: "LinkedIn",
  instagram: "Instagram",
  facebook: "Facebook",
  direct: "Direct",
  other: "Other",
};

export const sourceLabel = (key: string) => SOURCE_LABELS[key] ?? key;

export const deviceLabel = (key: string) => ({ phone: "Phone", tablet: "Tablet", desktop: "Desktop" })[key] ?? key;

/** The country's English name from its two-letter code, or the code when the name is unknown. */
export function countryLabel(code: string): string {
  try {
    const name = new Intl.DisplayNames(["en"], { type: "region", fallback: "none" }).of(code);
    return name && name !== "Unknown Region" ? name : code;
  } catch {
    return code;
  }
}

type Sums = Pick<VisitorStats, "uniques" | "conversions">;

export const totalConversions = (s: Pick<VisitorStats, "conversions">) => s.conversions.guestRegistration + s.conversions.contact + s.conversions.rsvp;

/** Conversions as a percentage of unique visitors, to one decimal place; null with no visitors. */
export function conversionRate(s: Sums): number | null {
  if (s.uniques <= 0) return null;
  return Math.round((totalConversions(s) / s.uniques) * 1000) / 10;
}

/** admin_visitor_stats' jsonb as the app's type. Anything missing reads as zero or empty. */
export function visitorStatsFromJson(json: unknown): VisitorStats {
  const j = (json ?? {}) as Record<string, unknown>;
  const n = (v: unknown) => (typeof v === "number" ? v : Number(v ?? 0) || 0);
  const list = (v: unknown): VisitorCount[] =>
    Array.isArray(v) ? v.map((r: Record<string, unknown>) => ({ key: String(r.key), views: n(r.views), uniques: n(r.uniques) })) : [];
  const c = (j.conversions ?? {}) as Record<string, unknown>;
  return {
    views: n(j.views),
    uniques: n(j.uniques),
    conversions: { guestRegistration: n(c.guest_registration), contact: n(c.contact), rsvp: n(c.rsvp) },
    daily: Array.isArray(j.daily) ? j.daily.map((d: Record<string, unknown>) => ({ day: String(d.day), views: n(d.views), uniques: n(d.uniques) })) : [],
    pages: list(j.pages),
    sources: list(j.sources),
    campaigns: list(j.campaigns),
    devices: list(j.devices),
    countries: list(j.countries),
  };
}

/** The same sums as admin_visitor_stats, over fake store rows (tests and local runs). */
export function computeVisitorStats(rows: readonly FakeSiteVisitRow[], from: string, to: string): VisitorStats {
  checkRange(from, to);
  const inRange = rows.map((r) => ({ ...r, day: indiaDate(new Date(r.occurred_at)) })).filter((r) => r.day >= from && r.day <= to);
  const views = inRange.filter((r) => r.kind === "view");
  const dayKey = (r: { day: string; visitor_code: string }) => `${r.day}|${r.visitor_code}`;

  const daily: VisitorStats["daily"] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) {
    const today = views.filter((r) => r.day === d);
    daily.push({ day: d, views: today.length, uniques: new Set(today.map((r) => r.visitor_code)).size });
  }

  const top = (pick: (r: FakeSiteVisitRow) => string | null): VisitorCount[] => {
    const groups = new Map<string, { views: number; codes: Set<string> }>();
    for (const r of views) {
      const key = pick(r);
      if (key === null) continue;
      const g = groups.get(key) ?? { views: 0, codes: new Set<string>() };
      g.views += 1;
      g.codes.add(dayKey(r));
      groups.set(key, g);
    }
    return [...groups.entries()]
      .map(([key, g]) => ({ key, views: g.views, uniques: g.codes.size }))
      .sort((a, b) => b.views - a.views || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0))
      .slice(0, 10);
  };
  const count = (kind: FakeSiteVisitRow["kind"]) => inRange.filter((r) => r.kind === kind).length;

  return {
    views: views.length,
    uniques: new Set(views.map(dayKey)).size,
    conversions: { guestRegistration: count("guest_registration"), contact: count("contact"), rsvp: count("rsvp") },
    daily,
    pages: top((r) => r.path),
    sources: top((r) => r.source),
    campaigns: top((r) => r.utm_campaign),
    devices: top((r) => r.device),
    countries: top((r) => r.country),
  };
}
