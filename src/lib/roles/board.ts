import { formatInIndia } from "@/lib/datetime";
import type { MeetingRoleDoorRow } from "@/lib/forms/backend/types";
import { indiaDate } from "@/lib/forms/visit-dates";
import { whatsappSendUrl } from "@/lib/links";
import { cleanRoleText, groupBoard, type BoardGroup, type BoardRole } from "./roles";
import { rolesCallText } from "./whatsapp";

/**
 * What the role board on a meeting page shows (spec "PTC role board",
 * AC1 to AC7), as pure functions so the component only lays it out.
 */

/**
 * The club's T360 agenda page, the same pattern the database checks
 * (t360_meetings.agenda_url). Checked again here because the link becomes a
 * button: anything else, however close, gives no button. The one copy in the
 * app: the admin screens use it too. scripts/t360-sync.mjs keeps its own copy
 * (plain Node, no imports from src) that must match this one.
 */
export const T360_AGENDA_URL = /^https:\/\/app\.t360\.in\/weblogin\/pallikaranai-toastmasters-club\/agenda\/[0-9]{1,6}\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export function t360AgendaUrl(url: string | null | undefined): string | null {
  return typeof url === "string" && T360_AGENDA_URL.test(url) ? url : null;
}

export type RoleStatusView = { kind: "open" | "named" | "booked"; text: string };

/** "Open"; or, for a booked role, the site name the read door allowed (consent), else "Booked". */
export function roleStatus(role: Pick<MeetingRoleDoorRow, "status" | "display_name">): RoleStatusView {
  if (role.status !== "booked") return { kind: "open", text: "Open" };
  const name = role.display_name === null ? "" : cleanRoleText(role.display_name);
  return name ? { kind: "named", text: name } : { kind: "booked", text: "Booked" };
}

/** "From T360, updated 8:00 AM", with the date when that was an earlier day in India. */
export function syncedText(lastSyncedAt: string | null, now: Date): string {
  if (!lastSyncedAt) return "From T360";
  const time = formatInIndia(lastSyncedAt, "time");
  const sameDay = indiaDate(new Date(lastSyncedAt)) === indiaDate(now);
  return `From T360, updated ${time}${sameDay ? "" : `, ${formatInIndia(lastSyncedAt, "shortDate")}`}`;
}

export type RoleBoardView = {
  groups: BoardGroup<MeetingRoleDoorRow>[];
  /** The rows as read, for the WhatsApp roles call (it picks the open roles itself). */
  roles: readonly MeetingRoleDoorRow[];
  agendaUrl: string | null;
  lastSyncedAt: string | null;
};

/**
 * The board for a meeting, or null when it is not shown: the meeting is
 * over, or there is no role the board would show (AC7). Rows come only for
 * a published meeting matched one to one with a T360 meeting (the read door).
 */
export function roleBoard(args: { upcoming: boolean; rows: readonly MeetingRoleDoorRow[] }): RoleBoardView | null {
  if (!args.upcoming) return null;
  const groups = groupBoard(args.rows);
  if (groups.length === 0) return null;
  const agendaUrl = args.rows.map((r) => t360AgendaUrl(r.agenda_url)).find((u) => u !== null) ?? null;
  const synced = args.rows.flatMap((r) => (r.last_synced_at ? [r.last_synced_at] : [])).sort();
  return { groups, roles: args.rows, agendaUrl, lastSyncedAt: synced.at(-1) ?? null };
}

/** "Sunday, 6 December 2026, 4:00 PM to 6:00 PM": the date and time as the meeting page's heading shows them. */
export function meetingWhen(meeting: { startsAt: string; endsAt: string }): string {
  return `${formatInIndia(meeting.startsAt, "date")}, ${formatInIndia(meeting.startsAt, "time", meeting.endsAt)}`;
}

/** "Share open roles on WhatsApp": the roles call (open roles only, never a name) as an api.whatsapp.com link (AC6). */
export function rolesShareUrl(args: { meeting: { number: number; startsAt: string; endsAt: string }; pageUrl: string; roles: readonly BoardRole[]; bookOn?: "t360" | "site" }): string {
  return whatsappSendUrl(rolesCallText({ meetingNumber: args.meeting.number, when: meetingWhen(args.meeting), pageUrl: args.pageUrl, roles: args.roles, bookOn: args.bookOn }));
}
