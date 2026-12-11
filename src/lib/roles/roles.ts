/**
 * Meeting roles copied from T360: which ones the role board shows, in which
 * group and order. Main roles show open or booked; any other role (Table
 * Topics speakers, Listener, Quiz Master, unknown names) shows only once
 * someone has booked it. Spec: "PTC role board: spec", AC1 and AC2.
 * Role names come from T360 and are untrusted text: they are cleaned here
 * and only ever rendered as text.
 */

export type RoleStatus = "open" | "booked";

/** One role as the read door (or the admin data layer) gives it. */
export type BoardRole = {
  role_name: string;
  status: RoleStatus;
  /** The member's site name, only when the read door allows it (consent); never the raw T360 name. */
  display_name: string | null;
};

export type RoleGroup = "key" | "speakers" | "evaluators" | "tag" | "other";

export const GROUP_ORDER: readonly RoleGroup[] = ["key", "speakers", "evaluators", "tag", "other"];

export const GROUP_LABELS: Record<RoleGroup, string> = {
  key: "Key roles",
  speakers: "Speakers",
  evaluators: "Evaluators",
  tag: "TAG and support",
  other: "Other roles",
};

export type RoleClass = { group: RoleGroup; main: boolean; order: number; slot: number };

/** Main roles: a pattern on the cleaned, lower-case name, its group, and its order inside the group. */
const MAIN_ROLES: readonly { pattern: RegExp; group: RoleGroup; order: number }[] = [
  { pattern: /^(toastmaster of the day|tmod)$/, group: "key", order: 1 },
  { pattern: /^(general evaluator|ge)$/, group: "key", order: 2 },
  { pattern: /^(table topics? master|ttm)$/, group: "key", order: 3 },
  { pattern: /^prepared speaker( \d{1,2})?$/, group: "speakers", order: 1 },
  { pattern: /^ice ?breaker( speech)?( \d{1,2})?$/, group: "speakers", order: 2 },
  { pattern: /^educational speaker$/, group: "speakers", order: 3 },
  { pattern: /^(speech )?evaluator( \d{1,2})?$/, group: "evaluators", order: 1 },
  { pattern: /^timer$/, group: "tag", order: 1 },
  { pattern: /^ah[ -]?counter$/, group: "tag", order: 2 },
  { pattern: /^grammarian$/, group: "tag", order: 3 },
  { pattern: /^(sergeant at arms|saa)$/, group: "tag", order: 4 },
  { pattern: /^presiding officer$/, group: "tag", order: 5 },
];

// Control characters (C0, DEL, C1), Unicode line and paragraph separators, and
// the format characters that can hide or reorder text: zero-width and direction
// marks (U+200B to U+200F), bidi embeddings and overrides (U+202A to U+202E) and
// bidi isolates (U+2066 to U+2069). The database refuses all of them too.
const CONTROL = new RegExp("[\\u0000-\\u0008\\u000b\\u000c\\u000e-\\u001f\\u007f-\\u009f\\u200b-\\u200f\\u2028-\\u202e\\u2066-\\u2069]", "g");

/** Trims, turns any run of whitespace (line breaks and tabs included) into one space, drops control and format characters. */
export function cleanRoleText(text: string): string {
  return text.replace(CONTROL, "").replace(/\s+/g, " ").trim();
}

function slotNumber(name: string): number {
  const m = / (\d{1,2})$/.exec(name);
  return m ? Number(m[1]) : 0;
}

export function classifyRole(roleName: string): RoleClass {
  const name = cleanRoleText(roleName).toLowerCase();
  const slot = slotNumber(name);
  const hit = MAIN_ROLES.find((r) => r.pattern.test(name));
  return hit ? { group: hit.group, main: true, order: hit.order, slot } : { group: "other", main: false, order: 99, slot };
}

export type BoardOptions = {
  /** Keep open extras too (the admin panel lists every role); the public board leaves them out. */
  showOpenExtras?: boolean;
};

/** The roles the board shows, cleaned and in board order. */
export function boardRoles<T extends BoardRole>(roles: readonly T[], options: BoardOptions = {}): (T & { group: RoleGroup })[] {
  return roles
    .map((role) => ({
      ...role,
      role_name: cleanRoleText(role.role_name),
      display_name: role.display_name === null ? null : cleanRoleText(role.display_name) || null,
      cls: classifyRole(role.role_name),
    }))
    .filter((role) => role.role_name !== "" && (role.cls.main || role.status === "booked" || options.showOpenExtras === true))
    .sort(
      (a, b) =>
        GROUP_ORDER.indexOf(a.cls.group) - GROUP_ORDER.indexOf(b.cls.group) ||
        a.cls.order - b.cls.order ||
        a.cls.slot - b.cls.slot ||
        a.role_name.localeCompare(b.role_name),
    )
    .map(({ cls, ...role }) => ({ ...(role as unknown as T), group: cls.group }));
}

export type BoardGroup<T extends BoardRole> = { group: RoleGroup; label: string; roles: (T & { group: RoleGroup })[] };

/** The board's roles split into its groups, empty groups left out. */
export function groupBoard<T extends BoardRole>(roles: readonly T[], options: BoardOptions = {}): BoardGroup<T>[] {
  const shown = boardRoles(roles, options);
  return GROUP_ORDER.map((group) => ({ group, label: GROUP_LABELS[group], roles: shown.filter((r) => r.group === group) })).filter(
    (g) => g.roles.length > 0,
  );
}

/** How many main roles are still open, out of the main roles T360 has for the meeting. */
export function openMainRoleCount(roles: readonly Pick<BoardRole, "role_name" | "status">[]): { open: number; total: number } {
  const main = roles.filter((r) => classifyRole(r.role_name).main);
  return { open: main.filter((r) => r.status === "open").length, total: main.length };
}
