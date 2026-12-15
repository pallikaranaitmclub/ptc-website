#!/usr/bin/env node
/**
 * T360 sync: turns saved T360 tool results into one role board snapshot and
 * sends it to the database's write door (public.t360_apply_snapshot), which
 * applies it in one transaction. See ops/t360-sync.md.
 *
 *   node scripts/t360-sync.mjs [--dry-run] <folder>
 *
 * The folder holds the raw tool results, saved exactly as the tools returned
 * them: upcoming.json (get_upcoming_meetings) and roles-<meetingId>.json (one
 * get_meeting_roles result per upcoming meeting).
 *
 * Settings come from the environment only: SUPABASE_URL, SUPABASE_ANON_KEY,
 * T360_SYNC_SECRET. The script never prints the secret, a name or any other
 * T360 text: only counts and short error codes. T360 text is data; it is
 * sent as JSON and never pasted into SQL or a command line.
 *
 * Exit code 0: sent and applied (or a dry run). 1: refused or failed.
 * Plain Node 22, no dependencies. The pure functions are exported for tests
 * (src/lib/t360/sync-script.test.ts).
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

/** Limits of the write door (contract, "Write door"); the door checks them again. */
export const LIMITS = Object.freeze({ meetings: 10, rolesPerMeeting: 80, role: 80, classification: 80, assignedTo: 100 });

/**
 * The club's T360 agenda page. A copy, since this script is plain Node with no
 * imports from src: it must match T360_AGENDA_URL in src/lib/roles/board.ts and
 * the agenda_url check in supabase/migrations/20261211090000_role_board.sql.
 */
export const AGENDA_URL_PATTERN =
  /^https:\/\/app\.t360\.in\/weblogin\/pallikaranai-toastmasters-club\/agenda\/[0-9]{1,6}\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const TIME = /^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/;
// C0, DEL and C1 control characters (line breaks and tabs included), and the
// Unicode format characters that can hide or reorder text: zero-width and
// direction marks, bidi embeddings and overrides, bidi isolates. The door
// refuses the same set.
const CONTROL = /[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/;
const ERROR_CODE = /^[a-z0-9_]{1,40}$/;
const USAGE = "usage: node scripts/t360-sync.mjs [--dry-run] <folder>";

/** A refusal with a short code; the message is the code too, so nothing from T360 is ever repeated. */
export class SyncRefused extends Error {
  /** @param {string} code */
  constructor(code) {
    super(code);
    this.name = "SyncRefused";
    this.code = code;
  }
}

/** @param {string} code @returns {never} */
function refuse(code) {
  throw new SyncRefused(code);
}

/** @param {unknown} v @returns {v is Record<string, any>} */
const isObject = (v) => typeof v === "object" && v !== null && !Array.isArray(v);

/**
 * @typedef {{ t360_role_id: string, role: string, classification: string | null, status: string, assigned_to: string | null }} SnapshotRole
 * @typedef {{ t360_meeting_id: string, date: string, number: number | null, start_time: string | null, end_time: string | null, agenda_url: string | null, roles: SnapshotRole[] }} SnapshotMeeting
 * @typedef {{ meetings: SnapshotMeeting[] }} Snapshot
 */

/**
 * T360 tool results start with a short notice line before the JSON. Drops
 * everything before the first line that starts with "{" or "[", but only
 * when that preamble is at most 500 characters. Never looks inside the JSON.
 * @param {string} text
 */
function withoutNotice(text) {
  const t = text.trimStart();
  if (t.startsWith("{") || t.startsWith("[")) return t;
  const m = /\r?\n[ \t]*(?=[[{])/.exec(t);
  if (!m || m.index > 500) return t; // JSON.parse then refuses it
  return t.slice(m.index + m[0].length);
}

/**
 * A tool result as saved: plain JSON, or the tool's content blocks
 * ([{ type: "text", text: "<json>" }] or { content: [...] }) around it.
 * @param {string} text
 * @returns {any}
 */
export function parseToolResult(text) {
  /** @param {string} t */
  const parse = (t) => {
    try {
      return JSON.parse(withoutNotice(t));
    } catch {
      return refuse("bad_json");
    }
  };
  /** @param {unknown} v */
  const blocks = (v) => Array.isArray(v) && v.length > 0 && v.every((b) => isObject(b) && b.type === "text" && typeof b.text === "string");
  const value = parse(text);
  if (blocks(value)) return parse(value.map((/** @type {{ text: string }} */ b) => b.text).join(""));
  if (isObject(value) && blocks(value.content) && !("upcoming" in value) && !("roles" in value)) {
    return parse(value.content.map((/** @type {{ text: string }} */ b) => b.text).join(""));
  }
  return value;
}

/** @param {unknown} v @returns {number | null} "104" -> 104; anything but a positive whole number -> null */
function parseNumber(v) {
  const s = typeof v === "number" ? String(v) : typeof v === "string" ? v.trim() : "";
  if (!/^\d{1,10}$/.test(s)) return null;
  const n = Number(s);
  return n > 0 && n <= 2147483647 ? n : null;
}

/** @param {unknown} v @returns {string | null} */
function optionalText(v) {
  if (v === null || v === undefined) return null;
  const s = String(v);
  return s.trim() === "" ? null : s;
}

/**
 * The contract's snapshot from the raw results. T360's status passes through
 * unchanged, so validateSnapshot (and the door) refuse any status but "open"
 * or "booked" with bad_status; nothing is ever mapped. Only a booked role
 * carries a name.
 * @param {unknown} upcomingResult the get_upcoming_meetings result
 * @param {(meetingId: any) => unknown} rolesFor the get_meeting_roles result of one meeting
 * @returns {Snapshot}
 */
export function buildSnapshot(upcomingResult, rolesFor) {
  if (!isObject(upcomingResult)) refuse("bad_shape");
  const list = Array.isArray(upcomingResult.upcoming) ? upcomingResult.upcoming : Array.isArray(upcomingResult.meetings) ? upcomingResult.meetings : refuse("bad_shape");
  return {
    meetings: list.map((/** @type {unknown} */ m) => {
      if (!isObject(m)) refuse("bad_shape");
      const result = rolesFor(m.id);
      if (!isObject(result) || !Array.isArray(result.roles)) refuse("bad_shape");
      if (isObject(result.meeting) && result.meeting.id !== undefined && result.meeting.id !== m.id) refuse("roles_mismatch");
      return {
        t360_meeting_id: m.id,
        date: m.date,
        number: parseNumber(m.number),
        start_time: optionalText(m.start_time),
        end_time: optionalText(m.end_time),
        agenda_url: optionalText(m.agenda_link),
        roles: result.roles.map((/** @type {unknown} */ r) => {
          if (!isObject(r)) refuse("bad_shape");
          return {
            t360_role_id: r.role_id,
            role: r.role,
            classification: optionalText(r.classification),
            status: r.status,
            assigned_to: r.status === "booked" ? optionalText(r.assigned_to) : null,
          };
        }),
      };
    }),
  };
}

/** @param {unknown} v */
function realDate(v) {
  const m = typeof v === "string" ? DATE.exec(v) : null;
  if (!m) return false;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return d.getUTCFullYear() === Number(m[1]) && d.getUTCMonth() === Number(m[2]) - 1 && d.getUTCDate() === Number(m[3]);
}

/**
 * Text as the door measures it: no control characters, then at most `max`
 * characters once trimmed with inner whitespace collapsed.
 * @param {unknown} v @param {number} max @param {string} code @param {boolean} required
 */
function checkText(v, max, code, required) {
  if (v === null || v === undefined) {
    if (required) refuse(code);
    return;
  }
  if (typeof v !== "string") refuse(code);
  if (CONTROL.test(v)) refuse("control_chars");
  const length = [...v.trim().replace(/\s+/g, " ")].length;
  if ((required && length === 0) || length > max) refuse(code);
}

/**
 * The door's checks, before anything is sent (all or nothing).
 * @param {unknown} snapshot
 */
export function validateSnapshot(snapshot) {
  if (!isObject(snapshot) || !Array.isArray(snapshot.meetings)) refuse("bad_shape");
  if (snapshot.meetings.length > LIMITS.meetings) refuse("too_many_meetings");
  const dates = new Set();
  const roleIds = new Set();
  for (const m of snapshot.meetings) {
    if (!isObject(m) || !Array.isArray(m.roles)) refuse("bad_shape");
    if (typeof m.t360_meeting_id !== "string" || !UUID.test(m.t360_meeting_id)) refuse("bad_id");
    if (!realDate(m.date)) refuse("bad_date");
    if (dates.has(m.date)) refuse("duplicate_date");
    dates.add(m.date);
    if (m.number !== null && !(Number.isInteger(m.number) && m.number > 0 && m.number <= 2147483647)) refuse("bad_number");
    for (const t of [m.start_time, m.end_time]) if (t !== null && (typeof t !== "string" || !TIME.test(t))) refuse("bad_time");
    if (m.agenda_url !== null && (typeof m.agenda_url !== "string" || !AGENDA_URL_PATTERN.test(m.agenda_url))) refuse("bad_agenda_url");
    if (m.roles.length === 0) refuse("no_roles");
    if (m.roles.length > LIMITS.rolesPerMeeting) refuse("too_many_roles");
    for (const r of m.roles) {
      if (!isObject(r)) refuse("bad_shape");
      if (typeof r.t360_role_id !== "string" || !UUID.test(r.t360_role_id)) refuse("bad_id");
      const key = r.t360_role_id.toLowerCase();
      if (roleIds.has(key)) refuse("duplicate_role_id");
      roleIds.add(key);
      checkText(r.role, LIMITS.role, "bad_role", true);
      checkText(r.classification, LIMITS.classification, "bad_classification", false);
      if (r.status !== "open" && r.status !== "booked") refuse("bad_status");
      checkText(r.assigned_to, LIMITS.assignedTo, "bad_assigned_to", false);
      if (r.status === "open" && r.assigned_to !== null) refuse("bad_assigned_to");
    }
  }
}

/** @param {Snapshot} snapshot */
export function snapshotCounts(snapshot) {
  const roles = snapshot.meetings.flatMap((m) => m.roles);
  const booked = roles.filter((r) => r.status === "booked").length;
  return { meetings: snapshot.meetings.length, roles: roles.length, open: roles.length - booked, booked };
}

/** @param {string} dir @param {string} name */
function readResult(dir, name) {
  const file = join(dir, name);
  if (!existsSync(file)) refuse("missing_file");
  return parseToolResult(readFileSync(file, "utf8"));
}

/**
 * Reads the folder, builds the snapshot and checks it.
 * @param {string} dir
 * @returns {Snapshot}
 */
export function readSnapshot(dir) {
  const upcoming = readResult(dir, "upcoming.json");
  const snapshot = buildSnapshot(upcoming, (id) => {
    // a file name is built only from a uuid, never from other T360 text
    if (typeof id !== "string" || !UUID.test(id)) refuse("bad_id");
    return readResult(dir, `roles-${id.toLowerCase()}.json`);
  });
  validateSnapshot(snapshot);
  return snapshot;
}

/** @param {Record<string, string | undefined>} env */
function settings(env) {
  const key = env.SUPABASE_ANON_KEY?.trim();
  const secret = env.T360_SYNC_SECRET?.trim();
  let url;
  try {
    url = new URL(env.SUPABASE_URL?.trim() ?? "");
  } catch {
    return null;
  }
  if (url.protocol !== "https:" || !key || !secret) return null;
  return { endpoint: `${url.origin}/rest/v1/rpc/t360_apply_snapshot`, key, secret };
}

/** @param {unknown} n */
const count = (n) => (Number.isInteger(n) ? String(n) : "?");

/**
 * @param {string[]} argv
 * @param {Record<string, string | undefined>} env
 * @param {{ fetch?: typeof fetch, log?: (line: string) => void, error?: (line: string) => void }} [io]
 * @returns {Promise<0 | 1>}
 */
export async function main(argv, env, io = {}) {
  const fetchImpl = io.fetch ?? globalThis.fetch;
  const log = io.log ?? ((/** @type {string} */ line) => console.log(line));
  const fail = io.error ?? io.log ?? ((/** @type {string} */ line) => console.error(line));
  const dryRun = argv.includes("--dry-run");
  const folders = argv.filter((a) => a !== "--dry-run");
  if (folders.length !== 1) {
    fail(`failed ${USAGE}`);
    return 1;
  }

  let snapshot;
  try {
    snapshot = readSnapshot(folders[0]);
  } catch (e) {
    fail(e instanceof SyncRefused ? `refused ${e.code}` : "failed read_error");
    return 1;
  }

  if (dryRun) {
    const c = snapshotCounts(snapshot);
    log(`dry-run meetings=${c.meetings} roles=${c.roles} open=${c.open} booked=${c.booked}`);
    return 0;
  }

  const s = settings(env);
  if (!s) {
    fail("failed missing_env");
    return 1;
  }

  let response;
  try {
    response = await fetchImpl(s.endpoint, {
      method: "POST",
      headers: { apikey: s.key, Authorization: `Bearer ${s.key}`, "Content-Type": "application/json" },
      body: JSON.stringify({ p_secret: s.secret, p_snapshot: snapshot }),
      // never follow a redirect: the body carries the secret
      redirect: "error",
      signal: AbortSignal.timeout(30_000),
    });
  } catch {
    fail("failed network");
    return 1;
  }
  if (!response.ok) {
    fail(`failed http_${response.status}`);
    return 1;
  }
  let body;
  try {
    body = await response.json();
  } catch {
    fail("failed bad_response");
    return 1;
  }
  if (isObject(body) && body.ok === true) {
    log(`ok meetings=${count(body.meetings)} roles=${count(body.roles)} deleted=${count(body.deleted)} linked=${count(body.linked)} created=${count(body.created)}`);
    return 0;
  }
  const code = isObject(body) && typeof body.error === "string" && ERROR_CODE.test(body.error) ? body.error : "bad_response";
  fail(`refused ${code}`);
  return 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = await main(process.argv.slice(2), process.env);
}
