/**
 * Role booking on the website (migration 20261216090000_site_role_booking.sql):
 * the role template, what kind of details a slot takes, checking those
 * details, and which button a slot shows. Pure functions; "now" is passed in.
 * The database checks everything again; these only give plain answers early.
 */
import type { SlotDoorRow } from "@/lib/forms/backend/types";
import { cleanRoleText, groupBoard, type BoardGroup, type RoleStatus } from "./roles";

export type { SlotDoorRow };

const range = (name: string, n: number) => Array.from({ length: n }, (_, i) => `${name} ${i + 1}`);

/** The 38 slots of T360 Meeting #105, the board's order. "Set up roles" adds the ones a meeting does not have. */
export const ROLE_TEMPLATE: readonly string[] = [
  "Toastmaster of the Day",
  "General Evaluator",
  "Table Topics Master",
  "Presiding Officer",
  "Sergeant at Arms",
  ...range("Prepared Speaker", 3),
  ...range("Ice Breaker Speech", 5),
  "Educational Speaker",
  "Keynote Speaker",
  ...range("Evaluator", 5),
  "Timer",
  "Ah Counter",
  "Grammarian",
  "Guest Introducer",
  "Listener",
  "Quiz Master",
  ...range("Table Topics Speaker", 12),
];

/** As the database's unique index: trimmed, inner spaces collapsed, lower case. */
export const slotNameKey = (name: string) => cleanRoleText(name).toLowerCase();

/** The template roles a meeting with these slot names does not have yet, in template order. */
export function missingTemplateRoles(existing: readonly string[]): string[] {
  const have = new Set(existing.map(slotNameKey));
  return ROLE_TEMPLATE.filter((n) => !have.has(slotNameKey(n)));
}

export type SlotKind = "speech" | "grammarian" | "tmod" | "table_topics" | null;

/** As private.slot_kind in the database. */
export function slotKind(roleName: string): SlotKind {
  const n = slotNameKey(roleName);
  if (/^(prepared speaker|ice ?breaker( speech)?|educational speaker|keynote speakers?)( [0-9]{1,2})?$/.test(n)) return "speech";
  if (n === "grammarian") return "grammarian";
  if (/^(toastmaster of the day|tmod)$/.test(n)) return "tmod";
  if (/^table topics? speaker( [0-9]{1,2})?$/.test(n)) return "table_topics";
  return null;
}

export type RoleDetails = {
  speechTitle: string | null;
  pathwaysPath: string | null;
  pathwaysLevel: number | null;
  project: string | null;
  minutesMin: number | null;
  minutesMax: number | null;
  word: string | null;
  idiom: string | null;
  quote: string | null;
  theme: string | null;
};

export const EMPTY_DETAILS: RoleDetails = {
  speechTitle: null,
  pathwaysPath: null,
  pathwaysLevel: null,
  project: null,
  minutesMin: null,
  minutesMax: null,
  word: null,
  idiom: null,
  quote: null,
  theme: null,
};

/** The table's limits: text 150 characters, the word of the day 50, level 1 to 5, minutes 1 to 60. */
export const ROLE_DETAIL_LIMITS = { text: 150, word: 50, levelMax: 5, minutesMax: 60 } as const;

/** The form fields each kind of role has (form names are the column names). */
export const DETAIL_FIELDS: Record<Exclude<SlotKind, null | "table_topics">, readonly string[]> = {
  speech: ["speech_title", "pathways_path", "pathways_level", "project", "minutes_min", "minutes_max"],
  grammarian: ["word", "idiom", "quote"],
  tmod: ["theme"],
};

// The database refuses these in any detail: control characters and the
// format characters that hide or reorder text.
const BAD_CHARS = /[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/;

export type DetailsResult = { ok: true; details: RoleDetails } | { ok: false; fieldErrors: Record<string, string> };

/**
 * Reads the detail fields of this kind of role from the form; every other
 * field is left out. Spaces and line breaks collapse, blank is none.
 */
export function validateRoleDetails(kind: SlotKind, raw: Record<string, string | undefined>): DetailsResult {
  const fields = kind === null || kind === "table_topics" ? [] : DETAIL_FIELDS[kind];
  const errors: Record<string, string> = {};
  const text = (name: string, max: number): string | null => {
    if (!fields.includes(name)) return null;
    const v = (raw[name] ?? "").replace(/[ \t\r\n]+/g, " ").trim();
    if (v === "") return null;
    if (BAD_CHARS.test(v)) errors[name] = "Remove the special characters.";
    else if ([...v].length > max) errors[name] = `Keep it to ${max} characters or fewer.`;
    return v;
  };
  const whole = (name: string, max: number, message: string): number | null => {
    if (!fields.includes(name)) return null;
    const v = (raw[name] ?? "").trim();
    if (v === "") return null;
    const n = /^\d{1,2}$/.test(v) ? Number(v) : NaN;
    if (!(n >= 1 && n <= max)) {
      errors[name] = message;
      return null;
    }
    return n;
  };
  const details: RoleDetails = {
    speechTitle: text("speech_title", ROLE_DETAIL_LIMITS.text),
    pathwaysPath: text("pathways_path", ROLE_DETAIL_LIMITS.text),
    pathwaysLevel: whole("pathways_level", ROLE_DETAIL_LIMITS.levelMax, "Choose a level from 1 to 5."),
    project: text("project", ROLE_DETAIL_LIMITS.text),
    minutesMin: whole("minutes_min", ROLE_DETAIL_LIMITS.minutesMax, "Enter minutes from 1 to 60."),
    minutesMax: whole("minutes_max", ROLE_DETAIL_LIMITS.minutesMax, "Enter minutes from 1 to 60."),
    word: text("word", ROLE_DETAIL_LIMITS.word),
    idiom: text("idiom", ROLE_DETAIL_LIMITS.text),
    quote: text("quote", ROLE_DETAIL_LIMITS.text),
    theme: text("theme", ROLE_DETAIL_LIMITS.text),
  };
  if (details.minutesMin !== null && details.minutesMax !== null && details.minutesMin > details.minutesMax && !errors.minutes_max) {
    errors.minutes_max = "The most minutes must not be less than the fewest.";
  }
  return Object.keys(errors).length > 0 ? { ok: false, fieldErrors: errors } : { ok: true, details };
}

const HOUR = 3600_000;
/** Members may withdraw until this long before the start. */
export const WITHDRAW_CLOSES_BEFORE_MS = 24 * HOUR;

/**
 * What a slot offers the viewer: "book" (an open slot, a signed-in member),
 * "login" (an open slot, a visitor who is not signed in), "withdraw" (your
 * own, more than 24 hours before the start), "ask_vpe" (your own, later),
 * or "none". blocked: the one-role rule would refuse this booking.
 */
export type SlotAction = "book" | "login" | "withdraw" | "ask_vpe" | "none";

export function slotAction(args: {
  status: RoleStatus;
  mine: boolean;
  signedIn: boolean;
  member: boolean;
  blocked: boolean;
  startsAt: string;
  now: Date;
}): SlotAction {
  const start = Date.parse(args.startsAt);
  const now = args.now.getTime();
  if (args.mine) return now >= start - WITHDRAW_CLOSES_BEFORE_MS ? "ask_vpe" : "withdraw";
  if (args.status !== "open" || now >= start) return "none";
  if (!args.signedIn) return "login";
  return args.member && !args.blocked ? "book" : "none";
}

/** Whether the one-role rule refuses this slot for a member who holds these slots in the meeting. */
export function blockedByOneRole(roleName: string, heldRoleNames: readonly string[]): boolean {
  const tt = slotKind(roleName) === "table_topics";
  return heldRoleNames.some((h) => (slotKind(h) === "table_topics") === tt);
}

/** Every slot of the meeting in the board's groups and order (open extras included: members book them). */
export function siteBoardGroups(rows: readonly SlotDoorRow[]): BoardGroup<SlotDoorRow>[] {
  return groupBoard(rows, { showOpenExtras: true });
}
