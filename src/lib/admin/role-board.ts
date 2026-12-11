/**
 * The role board on the admin screens (spec "PTC role board", AC8 and AC11):
 * matching site meetings to T360 meetings by India date, the open roles line,
 * every role in the board's group order, and whether the scheduled sync is
 * late. Pure functions; "now" is always passed in.
 */
import { formatCalendarDate, formatInIndia } from "@/lib/datetime";
import { cleanRoleText, groupBoard, openMainRoleCount, type RoleGroup } from "@/lib/roles/roles";
import { indiaToUtc, utcToIndia } from "./times";
import type { AdminMeetingRole, MeetingStatus, T360Meeting, T360SyncSummary } from "./types";

export type T360Match = { kind: "none" } | { kind: "one"; meeting: T360Meeting } | { kind: "several"; count: number };

/** The T360 meeting on the site meeting's India date. Two on one date match neither, as the public read door does. */
export function matchT360(siteStartsAt: string, t360: readonly T360Meeting[]): T360Match {
  const date = utcToIndia(siteStartsAt).date;
  const same = t360.filter((m) => m.meetingDate === date);
  if (same.length === 0) return { kind: "none" };
  if (same.length > 1) return { kind: "several", count: same.length };
  return { kind: "one", meeting: same[0] };
}

/** A T360 meeting the website does not show: siteDraft when the site meeting on that date is only a draft. */
export type T360Orphan = T360Meeting & { siteDraft: boolean };

/**
 * T360 meetings from today (India date) on with no published site meeting on
 * that date; soonest first. Only a published site meeting covers a T360
 * meeting, since the website shows no roles for a draft.
 */
export function t360WithoutSiteMeeting(t360: readonly T360Meeting[], site: readonly { startsAt: string; status: MeetingStatus }[], now: Date): T360Orphan[] {
  const today = utcToIndia(now.toISOString()).date;
  const published = new Set(site.filter((m) => m.status === "published").map((m) => utcToIndia(m.startsAt).date));
  const drafts = new Set(site.filter((m) => m.status !== "published").map((m) => utcToIndia(m.startsAt).date));
  return t360
    .filter((m) => m.meetingDate >= today && !published.has(m.meetingDate))
    .map((m) => ({ ...m, siteDraft: drafts.has(m.meetingDate) }))
    .sort((a, b) => a.meetingDate.localeCompare(b.meetingDate));
}

/** "Open roles: X of Y" over the main roles T360 has (extras never count). */
export function openRolesLine(roles: readonly Pick<AdminMeetingRole, "roleName" | "status">[]): string {
  const { open, total } = openMainRoleCount(roles.map((r) => ({ role_name: r.roleName, status: r.status })));
  return total === 0 ? "No main roles in T360 yet" : `Open roles: ${open} of ${total}`;
}

export type AdminRoleGroup = { group: RoleGroup; label: string; roles: AdminMeetingRole[] };

/** Every role (the public board hides open extras; admins see them all), in the board's groups and order. */
export function adminRoleGroups(roles: readonly AdminMeetingRole[]): AdminRoleGroup[] {
  const rows = roles.map((role) => ({ role_name: role.roleName, status: role.status, display_name: null, role }));
  return groupBoard(rows, { showOpenExtras: true }).map((g) => ({
    group: g.group,
    label: g.label,
    roles: g.roles.map((r) => r.role),
  }));
}

/** Scheduled sync runs, India time (cron 30 2,5,8,11,14 * * * in UTC). */
export const SYNC_TIMES_INDIA = ["08:00", "11:00", "14:00", "17:00", "20:00"] as const;

const HOUR = 3600_000;

/** The newest scheduled run time at or before `at`. */
export function latestScheduledRun(at: Date): Date {
  const today = utcToIndia(at.toISOString()).date;
  const slots = SYNC_TIMES_INDIA.map((t) => Date.parse(indiaToUtc(today, t)!));
  // before 8:00 AM India the latest run was 8:00 PM the day before, 12 hours before today's first
  slots.unshift(slots[0] - 12 * HOUR);
  return new Date(Math.max(...slots.filter((ms) => ms <= at.getTime())));
}

export type SyncHealth =
  | { state: "never" }
  | { state: "ok"; lastOkAt: string }
  | { state: "late"; lastOkAt: string | null; dueAt: string };

/**
 * "never" when no real run (ok or refused) has ever happened: the sync is
 * not switched on yet. Wrong-secret calls never count as a run.
 * "late" when the newest scheduled run that is more than an hour old has no
 * successful run at or after it (so a sync down overnight still warns at
 * 8:30 AM). Otherwise "ok".
 */
export function syncHealth(now: Date, summary: T360SyncSummary): SyncHealth {
  if (summary.lastRun === null && summary.lastOkAt === null) return { state: "never" };
  const due = latestScheduledRun(new Date(now.getTime() - HOUR - 1));
  if (summary.lastOkAt !== null && Date.parse(summary.lastOkAt) >= due.getTime()) return { state: "ok", lastOkAt: summary.lastOkAt };
  return { state: "late", lastOkAt: summary.lastOkAt, dueAt: due.toISOString() };
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"} ago`;

/** "just now", "25 minutes ago", "9 hours ago" (up to 47), then days. */
export function timeAgo(iso: string, now: Date): string {
  const ms = now.getTime() - Date.parse(iso);
  const minutes = Math.floor(ms / 60_000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return plural(minutes, "minute");
  const hours = Math.floor(minutes / 60);
  if (hours < 48) return plural(hours, "hour");
  return plural(Math.floor(hours / 24), "day");
}

/** One role on the admin panel: Open, or Booked with the raw T360 name and whether it is linked to a person. */
export function roleStatusText(role: Pick<AdminMeetingRole, "status" | "t360Name" | "personId" | "personName">): string {
  if (role.status === "open") return "Open";
  const name = role.t360Name === null ? "" : cleanRoleText(role.t360Name);
  if (name === "") return "Booked (no name in T360, not linked)";
  if (role.personId === null) return `Booked: ${name} (not linked)`;
  return `Booked: ${name} (linked to ${role.personName ?? "a person"})`;
}

export function t360WithoutSiteMeetingLine(m: Pick<T360Orphan, "meetingDate" | "siteDraft">): string {
  const date = formatCalendarDate(m.meetingDate);
  return m.siteDraft ? `T360 has a meeting on ${date}, but the site meeting that day is a draft.` : `T360 has a meeting on ${date} with no site meeting.`;
}

const when = (iso: string) => `${formatInIndia(iso, "date")}, ${formatInIndia(iso, "time")}`;
const ERROR_CODE = /^[a-z0-9_]{1,40}$/;

/** The database logs at most this many wrong-secret calls an hour (t360_apply_snapshot). */
export const WRONG_SECRET_LOG_CAP = 30;

/**
 * "3 calls with a wrong secret in the last hour. ..." or nothing when there
 * were none. They are logged without asking who made them: the public key
 * is enough to make one, so they alone are no reason to rotate the secret.
 */
export function wrongSecretLine(count: number): string | null {
  if (!(count > 0)) return null;
  const calls = count >= WRONG_SECRET_LOG_CAP ? `${WRONG_SECRET_LOG_CAP} or more calls` : count === 1 ? "1 call" : `${count} calls`;
  return `${calls} with a wrong secret in the last hour. Anyone with the website's public key can make these calls, so they are not by themselves a reason to change the sync secret.`;
}

/** The sync line on the admin screens: info while on time (or never run), an error once late (AC11). */
export function syncStatusNotice(now: Date, summary: T360SyncSummary): { tone: "info" | "error"; text: string } {
  const health = syncHealth(now, summary);
  const wrong = wrongSecretLine(summary.wrongSecretLastHour);
  const notice = (tone: "info" | "error", parts: string[]) => ({ tone, text: [...parts, ...(wrong ? [wrong] : [])].join(" ") });
  if (health.state === "never") return notice("info", ["No T360 update yet. Roles show here once the T360 sync is switched on."]);
  const last = (lastOkAt: string) => `Last T360 update: ${when(lastOkAt)} (${timeAgo(lastOkAt, now)}).`;
  if (health.state === "ok") return notice("info", [last(health.lastOkAt)]);
  const parts = [`The T360 update is late: the one due at ${formatInIndia(health.dueAt, "time")} on ${formatInIndia(health.dueAt, "date")} has not worked.`];
  parts.push(health.lastOkAt === null ? "No T360 update has worked yet." : `${last(health.lastOkAt)} The website keeps showing the roles from that update.`);
  const run = summary.lastRun;
  if (run && run.outcome === "refused" && run.errorCode && ERROR_CODE.test(run.errorCode)) parts.push(`The last try was refused (${run.errorCode}).`);
  return notice("error", parts);
}
