import { isVoteCategory, VOTE_CATEGORIES } from "@/lib/feedback/types";
import type { HistoryRole, MeetingRecap, PersonHistory, RecapRole, RecapWinner } from "./types";

/**
 * Reads the jsonb of public_meeting_recap, member_meeting_recap,
 * member_my_history and admin_member_history. Anything malformed is left
 * out (a row) or gives null (the whole recap), so a page shows less rather
 * than breaking.
 */

type Json = Record<string, unknown>;
const obj = (v: unknown): Json | null => (typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Json) : null);
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const text = (v: unknown): string | null => (typeof v === "string" && v.trim() !== "" ? v : null);
const int = (v: unknown): number | null => (typeof v === "number" && Number.isInteger(v) ? v : typeof v === "string" && /^\d{1,9}$/.test(v) ? Number(v) : null);
const ymd = (v: unknown): string | null => (typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null);

function iso(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const t = Date.parse(v);
  return Number.isNaN(t) ? null : new Date(t).toISOString();
}

function role(raw: unknown): RecapRole[] {
  const r = obj(raw);
  const roleName = text(r?.role_name);
  if (!r || !roleName) return [];
  const out: RecapRole = { roleName, kind: text(r.kind), displayName: text(r.display_name), speechTitle: text(r.speech_title) };
  if ("name" in r) {
    out.name = text(r.name);
    out.pathwaysPath = text(r.pathways_path);
    out.pathwaysLevel = int(r.pathways_level);
    out.project = text(r.project);
  }
  return [out];
}

function winner(raw: unknown): RecapWinner[] {
  const w = obj(raw);
  if (!w || !isVoteCategory(w.category)) return [];
  const out: RecapWinner = { category: w.category, displayName: text(w.display_name) };
  if ("name" in w) out.name = text(w.name);
  return [out];
}

/** A recap, or null when the door gave nothing usable. */
export function recapFromJson(raw: unknown): MeetingRecap | null {
  const r = obj(raw);
  const number = int(r?.number);
  const startsAt = iso(r?.starts_at);
  if (!r || number === null || startsAt === null) return null;
  const att = obj(r.attendance);
  const winners = arr(r.winners).flatMap(winner);
  winners.sort((a, b) => VOTE_CATEGORIES.indexOf(a.category) - VOTE_CATEGORIES.indexOf(b.category));
  return {
    number,
    title: text(r.title) ?? `Meeting #${number}`,
    theme: text(r.theme),
    startsAt,
    endsAt: iso(r.ends_at),
    ended: r.ended === true,
    roles: arr(r.roles).flatMap(role),
    winners,
    attendance: { members: int(att?.members) ?? 0, guests: int(att?.guests) ?? 0 },
    word: text(r.word),
  };
}

function historyRole(raw: unknown): HistoryRole[] {
  const r = obj(raw);
  const meetingDate = ymd(r?.meeting_date);
  const roleName = text(r?.role_name);
  if (!r || !meetingDate || !roleName) return [];
  return [
    {
      meetingNumber: int(r.meeting_number),
      meetingDate,
      title: text(r.title),
      roleName,
      kind: text(r.kind),
      speechTitle: text(r.speech_title),
      pathwaysPath: text(r.pathways_path),
      pathwaysLevel: int(r.pathways_level),
      project: text(r.project),
    },
  ];
}

/** A person's history, or null when the door gave nothing (a login without a person). */
export function historyFromJson(raw: unknown): PersonHistory | null {
  const h = obj(raw);
  if (!h) return null;
  return {
    roles: arr(h.roles).flatMap(historyRole),
    attendance: arr(h.attendance).flatMap((x) => {
      const a = obj(x);
      const meetingNumber = int(a?.meeting_number);
      const meetingDate = ymd(a?.meeting_date);
      const checkedInAt = iso(a?.checked_in_at);
      return meetingNumber !== null && meetingDate && checkedInAt ? [{ meetingNumber, meetingDate, checkedInAt }] : [];
    }),
    wins: arr(h.wins).flatMap((x) => {
      const w = obj(x);
      const meetingNumber = int(w?.meeting_number);
      const meetingDate = ymd(w?.meeting_date);
      return w && meetingNumber !== null && meetingDate && isVoteCategory(w.category) ? [{ meetingNumber, meetingDate, category: w.category }] : [];
    }),
    awards: arr(h.awards).flatMap((x) => {
      const a = obj(x);
      const title = text(a?.title);
      const awardedOn = ymd(a?.awarded_on);
      return a && title && awardedOn ? [{ title, category: text(a.category) ?? "meeting_award", awardedOn, meetingNumber: int(a.meeting_number) }] : [];
    }),
  };
}
