import { CATEGORY_LABELS } from "@/lib/feedback/types";
import { formatInIndia } from "@/lib/datetime";
import type { MeetingRecap, PersonHistory, RecapRole } from "./types";

/**
 * Words built from a recap or a history: the TMOD's WhatsApp and LinkedIn
 * recap texts, the attendance line and the history summary. Pure functions,
 * so they are unit tested without a database.
 */

/** Kinds that are a prepared speech (timing kinds of private.meeting_day_kind). */
export const SPEECH_KINDS: ReadonlySet<string> = new Set(["ice_breaker", "speech", "educational"]);

/** "14 members and 5 guests", "1 member"; null when nobody checked in. */
export function attendanceLine(a: MeetingRecap["attendance"]): string | null {
  const part = (n: number, one: string, many: string) => (n > 0 ? `${n} ${n === 1 ? one : many}` : null);
  const bits = [part(a.members, "member", "members"), part(a.guests, "guest", "guests")].filter((x): x is string => x !== null);
  return bits.length > 0 ? bits.join(" and ") : null;
}

/** Name for the full (WhatsApp) text: the full name, else the masked one. */
const fullName = (r: { name?: string | null; displayName: string | null }) => r.name ?? r.displayName;

function speechLine(r: RecapRole, name: string | null): string {
  const who = name ?? r.roleName;
  return r.speechTitle ? `${who}: "${r.speechTitle}"` : who;
}

/**
 * The recap text. WhatsApp: full names (guests too), as the club's own
 * group. LinkedIn: only the names the public may see; a role or winner
 * without one is named by its role or category alone.
 */
export function recapShareText(recap: MeetingRecap, pageUrl: string, format: "whatsapp" | "linkedin"): string {
  const bold = (t: string) => (format === "whatsapp" ? `*${t}*` : t);
  const nameOf = (r: { name?: string | null; displayName: string | null }) => (format === "whatsapp" ? fullName(r) : r.displayName);
  const lines = [bold(`Meeting #${recap.number} recap`), formatInIndia(recap.startsAt, "date")];
  if (recap.theme) lines.push(`Theme: ${recap.theme}`);

  const winners = recap.winners.flatMap((w) => {
    const n = nameOf(w);
    return n ? [`${CATEGORY_LABELS[w.category]}: ${n}`] : [];
  });
  if (winners.length > 0) lines.push("", bold("Winners"), ...winners);

  const speeches = recap.roles.filter((r) => r.kind !== null && SPEECH_KINDS.has(r.kind));
  if (speeches.length > 0) lines.push("", bold("Speeches"), ...speeches.map((r) => `- ${speechLine(r, nameOf(r))}`));

  const others = recap.roles.filter((r) => !(r.kind !== null && SPEECH_KINDS.has(r.kind))).flatMap((r) => {
    const n = nameOf(r);
    return n ? [`${r.roleName}: ${n}`] : [];
  });
  if (others.length > 0) lines.push("", bold("Roles"), ...others);

  const extra: string[] = [];
  if (recap.word) extra.push(`Word of the day: ${recap.word}`);
  const came = attendanceLine(recap.attendance);
  if (came) extra.push(`We were ${came}.`);
  if (extra.length > 0) lines.push("", ...extra);

  lines.push("", `${format === "whatsapp" ? "Photos and recap" : "See how it went"}: ${pageUrl}`);
  return lines.join("\n");
}

export type HistorySummary = { meetings: number; roles: number; speeches: number; awards: number };

/** Counts for the summary line: meetings attended, roles, speeches, awards (vote wins and ExCom awards). */
export function historySummary(h: PersonHistory): HistorySummary {
  return {
    meetings: h.attendance.length,
    roles: h.roles.length,
    speeches: h.roles.filter((r) => r.kind !== null && SPEECH_KINDS.has(r.kind)).length,
    awards: h.wins.length + h.awards.length,
  };
}

/** "12 meetings, 9 roles, 3 speeches, 1 award". */
export function historySummaryLine(s: HistorySummary): string {
  const n = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;
  return [n(s.meetings, "meeting attended", "meetings attended"), n(s.roles, "role", "roles"), n(s.speeches, "speech", "speeches"), n(s.awards, "award", "awards")].join(", ");
}

export type PathProgress = { path: string; highestLevel: number | null; speeches: number };

/** Speeches by Pathways path (as the member typed it), the highest level given and the count; most speeches first. */
export function pathwaysProgress(h: PersonHistory): PathProgress[] {
  const byPath = new Map<string, PathProgress>();
  for (const r of h.roles) {
    const path = r.pathwaysPath?.trim();
    if (!path) continue;
    const k = path.toLowerCase();
    const p = byPath.get(k) ?? { path, highestLevel: null, speeches: 0 };
    p.speeches += 1;
    if (r.pathwaysLevel !== null && (p.highestLevel === null || r.pathwaysLevel > p.highestLevel)) p.highestLevel = r.pathwaysLevel;
    byPath.set(k, p);
  }
  return [...byPath.values()].sort((a, b) => b.speeches - a.speeches || a.path.localeCompare(b.path));
}
