import { groupBoard, type BoardRole } from "./roles";

/**
 * The "Share open roles on WhatsApp" message (spec AC6). Lists only open
 * roles the board shows, by group; never a member's name. Role text is
 * cleaned by groupBoard, so each role stays on its own line.
 */
export function rolesCallText(args: { meetingNumber: number; when: string; pageUrl: string; roles: readonly BoardRole[] }): string {
  const groups = groupBoard(args.roles.filter((r) => r.status === "open"));
  if (groups.length === 0) {
    return [`🎉 *All roles are booked for Meeting #${args.meetingNumber}*`, `📅 ${args.when}`, "", `See the meeting: ${args.pageUrl}`].join("\n");
  }
  const lines = [`🎤 *Roles open for Meeting #${args.meetingNumber}*`, `📅 ${args.when}`, ""];
  for (const g of groups) lines.push(`*${g.label}*`, ...g.roles.map((r) => `• ${r.role_name}`), "");
  lines.push(`👉 Book your role in T360. Details: ${args.pageUrl}`);
  return lines.join("\n");
}
