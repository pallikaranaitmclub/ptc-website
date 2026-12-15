import { groupBoard, type BoardRole } from "./roles";

/**
 * The "Share open roles on WhatsApp" message (spec AC6). Lists only open
 * roles the board shows, by group; never a member's name. Role text is
 * cleaned by groupBoard, so each role stays on its own line.
 */
export function rolesCallText(args: { meetingNumber: number; when: string; pageUrl: string; roles: readonly BoardRole[]; bookOn?: "t360" | "site" }): string {
  const groups = groupBoard(args.roles.filter((r) => r.status === "open"));
  if (groups.length === 0) {
    return [`🎉 *All roles are booked for Meeting #${args.meetingNumber}*`, `📅 ${args.when}`, "", `See the meeting: ${args.pageUrl}`].join("\n");
  }
  const lines = [`🎤 *Roles open for Meeting #${args.meetingNumber}*`, `📅 ${args.when}`, ""];
  for (const g of groups) lines.push(`*${g.label}*`, ...g.roles.map((r) => `• ${r.role_name}`), "");
  lines.push(args.bookOn === "site" ? `👉 See the roles and book on the club website: ${args.pageUrl}` : `👉 See the roles and book in T360: ${args.pageUrl}`);
  return lines.join("\n");
}
