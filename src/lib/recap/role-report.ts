import { SPEECH_KINDS } from "./text";

/**
 * The member role report for the VPE: how many roles each member took in the
 * last 3 and 6 months, and who took none. Built from the jsonb of
 * admin_role_report (supabase/migrations/20261226090000_role_report.sql),
 * which counts the same roles as "My history". Anything malformed is left
 * out, so the page shows less rather than breaking.
 */

export type RoleMix = { speeches: number; evaluations: number; tableTopics: number; other: number };

export type RoleReportMember = {
  id: string;
  name: string;
  three: number;
  six: number;
  /** What the six-month roles were. */
  mix: RoleMix;
  /** YYYY-MM-DD, India; their newest role of any age. */
  lastRoleOn: string | null;
};

/** How many of a period's meetings have their roles on the website. */
export type RoleCoverage = { withRoles: number; total: number };

export type RoleReport = {
  /** YYYY-MM-DD, India */
  today: string;
  threeFrom: string;
  sixFrom: string;
  /** Most roles in 6 months first, then in 3 months, then by name. */
  members: RoleReportMember[];
  coverage: { three: RoleCoverage; six: RoleCoverage };
  /** T360 names with booked roles that belong to no person yet; name null once retention cleared it. */
  unlinked: { name: string | null; three: number; six: number }[];
};

type Json = Record<string, unknown>;
const obj = (v: unknown): Json | null => (typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Json) : null);
const rows = (v: unknown): Json[] => (Array.isArray(v) ? v.map(obj).filter((x): x is Json => x !== null) : []);
const text = (v: unknown): string | null => (typeof v === "string" && v.trim() !== "" ? v.trim() : null);
const ymd = (v: unknown): string | null => (typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null);
type Named = { name: string | null };
type Counted = Named & { three: number; six: number };
const byName = (a: Named, b: Named) => (a.name ?? "").localeCompare(b.name ?? "", "en", { sensitivity: "base" });
const byCount = (a: Counted, b: Counted) => b.six - a.six || b.three - a.three || byName(a, b);

function mixOf(kinds: (string | null)[]): RoleMix {
  const mix: RoleMix = { speeches: 0, evaluations: 0, tableTopics: 0, other: 0 };
  for (const k of kinds) {
    if (k !== null && SPEECH_KINDS.has(k)) mix.speeches += 1;
    else if (k === "evaluator" || k === "general_evaluator") mix.evaluations += 1;
    else if (k === "table_topics") mix.tableTopics += 1;
    else mix.other += 1;
  }
  return mix;
}

export function roleReportFromJson(raw: unknown): RoleReport | null {
  const r = obj(raw);
  const today = ymd(r?.today);
  const threeFrom = ymd(r?.three_from);
  const sixFrom = ymd(r?.six_from);
  if (!r || !today || !threeFrom || !sixFrom) return null;

  const members = rows(r.members).flatMap((m): RoleReportMember[] => {
    const id = text(m.id);
    const name = text(m.name);
    if (!id || !name) return [];
    const taken = rows(m.roles).flatMap((x) => {
      const on = ymd(x.meeting_date);
      return on && on >= sixFrom && on <= today ? [{ on, kind: text(x.kind) }] : [];
    });
    return [{ id, name, three: taken.filter((x) => x.on >= threeFrom).length, six: taken.length, mix: mixOf(taken.map((x) => x.kind)), lastRoleOn: ymd(m.last_role_on) }];
  });

  const meetings = rows(r.meetings).flatMap((m) => {
    const on = ymd(m.meeting_date);
    return on ? [{ on, hasRoles: m.has_roles === true }] : [];
  });
  const cover = (list: typeof meetings): RoleCoverage => ({ withRoles: list.filter((m) => m.hasRoles).length, total: list.length });

  const unlinked = new Map<string, RoleReport["unlinked"][number]>();
  for (const u of rows(r.unlinked)) {
    const name = text(u.t360_name)?.replace(/\s+/g, " ") ?? null;
    const on = ymd(u.meeting_date);
    if (!on) continue;
    const key = name?.toLowerCase() ?? "";
    const row = unlinked.get(key) ?? { name, three: 0, six: 0 };
    row.six += 1;
    if (on >= threeFrom) row.three += 1;
    unlinked.set(key, row);
  }

  return {
    today,
    threeFrom,
    sixFrom,
    members: members.sort(byCount),
    coverage: { three: cover(meetings.filter((m) => m.on >= threeFrom)), six: cover(meetings) },
    unlinked: [...unlinked.values()].sort(byCount),
  };
}

/** Members with no role in the last 3 months, by name; `sixToo` when the 6 months are empty as well. */
export function membersWithoutRole(report: RoleReport): (RoleReportMember & { sixToo: boolean })[] {
  return report.members.filter((m) => m.three === 0).map((m) => ({ ...m, sixToo: m.six === 0 })).sort(byName);
}

/** "2 speeches, 1 evaluation, 3 other roles"; empty when there were none. */
export function roleMixLine(mix: RoleMix): string {
  const part = (n: number, one: string, many: string) => (n > 0 ? [`${n} ${n === 1 ? one : many}`] : []);
  return [
    ...part(mix.speeches, "speech", "speeches"),
    ...part(mix.evaluations, "evaluation", "evaluations"),
    ...part(mix.tableTopics, "Table Topics talk", "Table Topics talks"),
    ...part(mix.other, "other role", "other roles"),
  ].join(", ");
}
