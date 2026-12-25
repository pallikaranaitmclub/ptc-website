import { randomBytes } from "node:crypto";
import type { FakeGuestRow, FakeMeetingRow, FakeState, FakeStore } from "@/lib/forms/backend/fake";
import { indiaDate } from "@/lib/forms/visit-dates";
import { RoomError } from "@/lib/feedback/types";
import { fakeMeetingRecap, fakePersonHistory, fakeRoleReport } from "@/lib/recap/fake";
import { historyFromJson, recapFromJson } from "@/lib/recap/parse";
import { roleReportFromJson, type RoleReport } from "@/lib/recap/role-report";
import type { MeetingRecap, PersonHistory } from "@/lib/recap/types";
import type { FakeAhEntryRow, FakeGrammarEntryRow, FakeTimerEntryRow } from "./fake-tables";
import { TIMER_DEFAULTS, timerResult } from "./logic";
import {
  FILLER_WORDS,
  TIMER_KINDS,
  isFillerWord,
  isTimerKind,
  type AhRow,
  type AhSheet,
  type Attendance,
  type CheckInOutcome,
  type DayGateDoors,
  type DaySessionDoors,
  type FillerCounts,
  type FillerWord,
  type GrammarRow,
  type GrammarSheet,
  type GrammarWord,
  type MeetingTool,
  type MemberCheckIn,
  type MyGrammarNotes,
  type MyMeetingStats,
  type MyMeetingTool,
  type TimerKind,
  type TimerRow,
  type TimerSheet,
} from "./types";

/**
 * The meeting-day doors on the fake store, for tests and local runs only
 * (the fake backend is refused in production, src/lib/forms/config.ts).
 * They copy 20261222090000_meeting_day.sql: the order of the checks, the
 * limits, the error reasons, the India-date rules and the guest matching.
 */

const DAY_MS = 86_400_000;
const BAD_CHARS = /[\u0001-\u001f\u007f-\u009f\u200b-\u200f\u2028\u2029\u202a-\u202e\u2066-\u2069]/;
const TIMED = new Set<string>(TIMER_KINDS);
const KIND_ORDER = TIMER_KINDS as readonly string[];

const invalid = (field: string): never => {
  throw new RoomError("invalid_input", field);
};
const addDays = (ymd: string, days: number) => new Date(Date.parse(`${ymd}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);
const norm = (v: string) => v.trim().replace(/\s+/g, " ");
const key = (v: string) => norm(v).toLowerCase();
const byText = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/** As private.meeting_day_kind. */
export function meetingDayKind(roleName: string): string | null {
  const n = key(roleName);
  if (/^ice ?breaker( speech)?( [0-9]{1,2})?$/.test(n)) return "ice_breaker";
  if (/^educational speaker( [0-9]{1,2})?$/.test(n)) return "educational";
  if (/^(prepared speaker|keynote speakers?)( [0-9]{1,2})?$/.test(n)) return "speech";
  if (/^(speech )?evaluator( [0-9]{1,2})?$/.test(n)) return "evaluator";
  if (n === "general evaluator") return "general_evaluator";
  if (/^table topics? speaker( [0-9]{1,2})?$/.test(n)) return "table_topics";
  if (/^(toastmaster of the day|tmod)$/.test(n)) return "tmod";
  if (n === "timer") return "timer";
  if (/^ah[ -]?counter$/.test(n)) return "ah_counter";
  if (n === "grammarian") return "grammarian";
  return null;
}

/** As private.mobile_key: the 10 digits of an Indian mobile number, or null. */
export function mobileKey(phone: string | null | undefined): string | null {
  const d = (phone ?? "").replace(/[^0-9]/g, "");
  return /^(91|0)?[6-9][0-9]{9}$/.test(d) ? d.slice(-10) : null;
}

/** As private.room_text with several lines: CR LF to LF, tabs to spaces, trimmed of spaces and newlines. */
function manyLines(value: string | null, field: string, max: number): string | null {
  if (value === null) return null;
  const v = value.replace(/\r\n?/g, "\n").replace(/\t/g, " ").replace(/^[ \n]+|[ \n]+$/g, "") || null;
  if (v !== null && (/[\u0001-\u0009\u000b-\u001f\u007f-\u009f\u200b-\u200f\u2028\u2029\u202a-\u202e\u2066-\u2069]/.test(v) || [...v].length > max)) invalid(field);
  return v;
}

/** As private.room_text (one line). */
function oneLine(value: string | null, field: string, max: number, required: boolean): string | null {
  const v = value === null ? null : norm(value) || null;
  if (v === null && required) invalid(field);
  if (v !== null && (BAD_CHARS.test(v) || [...v].length > max)) invalid(field);
  return v;
}

type RosterRow = { sourceKey: string; personId: string | null; name: string; kind: string | null; ord: number };

/** As private.t360_meeting_id. */
function t360Of(s: FakeState, meeting: FakeMeetingRow): string | null {
  const date = indiaDate(new Date(meeting.starts_at));
  const same = s.t360_meetings.filter((t) => t.meeting_date === date);
  const other = s.meetings.some((m) => m.id !== meeting.id && m.status === "published" && indiaDate(new Date(m.starts_at)) === date);
  return same.length === 1 && !other ? same[0].t360_meeting_id : null;
}

/** As private.meeting_roster. */
function roster(s: FakeState, meeting: FakeMeetingRow): RosterRow[] {
  const nameOf = (personId: string | null, fallback: string | null) => (personId && s.people.find((p) => p.id === personId)?.full_name) || fallback;
  const raw =
    (meeting.role_booking ?? "t360") === "site"
      ? s.meeting_role_slots.filter((x) => x.meeting_id === meeting.id).map((x) => ({ sourceKey: `slot:${x.id}`, personId: x.person_id, name: nameOf(x.person_id, x.guest_name), role: x.role_name }))
      : s.meeting_roles
          .filter((x) => x.t360_meeting_id === t360Of(s, meeting) && x.status === "booked")
          .map((x) => ({ sourceKey: `t360:${x.id}`, personId: x.person_id, name: nameOf(x.person_id, x.t360_name), role: x.role_name }));
  const named: RosterRow[] = raw.flatMap((r) => {
    const name = [...norm(r.name ?? "")].slice(0, 100).join("").trim();
    return name && !BAD_CHARS.test(name) ? [{ sourceKey: r.sourceKey, personId: r.personId, name, kind: meetingDayKind(r.role), ord: 1 }] : [];
  });
  const cands: RosterRow[] = s.vote_candidates
    .filter((c) => c.meeting_id === meeting.id && c.category === "best_table_topics")
    .filter((c) => !named.some((n) => n.kind === "table_topics" && ((n.personId !== null && n.personId === c.person_id) || n.name.toLowerCase() === key(c.name))))
    .map((c) => ({ sourceKey: `cand:${c.id}`, personId: c.person_id, name: c.name, kind: "table_topics", ord: 2 }));
  return [...named, ...cands];
}

/** As private.ah_roster: once per person, else per name (case ignored); first by ord then source key. */
function ahRoster(s: FakeState, meeting: FakeMeetingRow): RosterRow[] {
  const seen = new Map<string, RosterRow>();
  for (const r of [...roster(s, meeting)].sort((a, b) => a.ord - b.ord || byText(a.sourceKey, b.sourceKey))) {
    const k = r.personId ?? r.name.toLowerCase();
    if (!seen.has(k)) seen.set(k, r);
  }
  return [...seen.values()];
}

/** As private.person_is_tmod. */
function isTmod(s: FakeState, meeting: FakeMeetingRow, personId: string | null): boolean {
  return personId !== null && roster(s, meeting).some((r) => r.personId === personId && r.kind === "tmod");
}

function countsOf(e: FakeAhEntryRow | undefined): FillerCounts {
  const c = {
    ah: e?.ah_count ?? 0,
    um: e?.um_count ?? 0,
    er: e?.er_count ?? 0,
    so: e?.so_count ?? 0,
    and: e?.and_count ?? 0,
    like: e?.like_count ?? 0,
    you_know: e?.you_know_count ?? 0,
    repeat: e?.repeat_count ?? 0,
    other: e?.other_count ?? 0,
  };
  return { ...c, total: FILLER_WORDS.reduce((sum, w) => sum + c[w], 0) };
}

class FakeDay {
  constructor(
    protected readonly store: FakeStore,
    protected readonly now: () => Date,
  ) {}

  protected get s(): FakeState {
    return this.store.state;
  }

  protected today(): string {
    return indiaDate(this.now());
  }

  protected id(): string {
    return crypto.randomUUID();
  }

  protected audit(actor: string | null, table: string, rowId: string, action: "insert" | "update" | "delete", columns: string[]): void {
    this.s.audit_log.push({ actor, table_name: table, row_id: rowId, action, changed_columns: columns, at: this.now().toISOString() });
  }

  /** As private.room_lookup: a published meeting's room, up to 7 days after its India date. */
  protected lookup(code: string): { meeting: FakeMeetingRow; indiaDate: string } | null {
    if (!/^[0-9a-f]{16}$/.test(code)) return null;
    const room = this.s.meeting_rooms.find((r) => r.code === code);
    const meeting = room && this.s.meetings.find((m) => m.id === room.meeting_id && m.status === "published");
    if (!meeting) return null;
    const date = indiaDate(new Date(meeting.starts_at));
    return this.today() > addDays(date, 7) ? null : { meeting, indiaDate: date };
  }

  /** As private.room_for_check_in. */
  protected forCheckIn(code: string): { meeting: FakeMeetingRow; indiaDate: string } {
    const r = this.lookup(code);
    if (!r) throw new RoomError("room_not_found");
    if (r.indiaDate !== this.today()) throw new RoomError("check_in_closed");
    return r;
  }
}

/** The guest door (gate secret). */
export class FakeDayGate extends FakeDay implements DayGateDoors {
  constructor(
    store: FakeStore,
    private readonly gateSecret: string | null,
    now: () => Date = () => new Date(),
  ) {
    super(store, now);
  }

  async roomGuestCheckIn(a: Parameters<DayGateDoors["roomGuestCheckIn"]>[0]): Promise<CheckInOutcome> {
    if (!this.gateSecret || a.gateSecret !== this.gateSecret) throw new RoomError("gate");
    const ip = a.ipHash.trim();
    if (!ip || ip.length > 128) invalid("ip_hash");
    const name = oneLine(a.fullName, "full_name", 100, true)!;
    const mobile = mobileKey(a.phone);
    if (!mobile) invalid("phone");
    const email = a.email === null ? null : a.email.trim() || null;
    if (email !== null && (email.length > 254 || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email))) invalid("email");
    const heard = oneLine(a.heardFrom, "heard_from", 100, false);
    if (a.consent !== true) invalid("consent");
    const { meeting, indiaDate: date } = this.forCheckIn(a.code);
    const since = this.now().getTime() - 3_600_000;
    if (this.s.form_rate_limits.filter((r) => r.form === "guest_check_in" && r.ip_hash === ip && Date.parse(r.created_at) > since).length >= 30) {
      throw new RoomError("rate_limited");
    }
    this.s.form_rate_limits.push({ form: "guest_check_in", ip_hash: ip, created_at: this.now().toISOString() });

    const regs = this.s.guest_registrations;
    const mine = regs.filter((g) => mobileKey(g.phone) === mobile);
    if (this.s.meeting_guest_checkins.some((c) => c.meeting_id === meeting.id && mine.some((g) => g.id === c.registration_id))) {
      this.store.persist();
      return "already";
    }
    const newest = (rows: FakeGuestRow[]) => [...rows].sort((x, y) => byText(y.created_at ?? "", x.created_at ?? "") || byText(x.id, y.id))[0];
    const stage = (g: FakeGuestRow) => g.stage ?? "registered";
    let reg = newest(mine.filter((g) => g.visit_date === date));
    let outcome: CheckInOutcome = "came";
    if (reg) {
      if (stage(reg) === "registered") {
        Object.assign(reg, { stage: "came", came_on: date });
        this.audit(null, "guest_registrations", reg.id, "update", ["stage", "came_on"]);
      }
    } else {
      const earlier = mine.filter((g) => ["came", "came_again", "joined"].includes(stage(g)));
      reg = newest(earlier.filter((g) => stage(g) === "joined")) ?? newest(earlier);
      if (reg && stage(reg) !== "joined") {
        Object.assign(reg, { stage: "came_again", came_again_on: date });
        this.audit(null, "guest_registrations", reg.id, "update", ["stage", "came_again_on"]);
        outcome = "came_again";
      }
    }
    if (reg) {
      // As the door: only with the email the registration already has.
      const same = email !== null && (reg.email ?? "").trim().toLowerCase() === email.toLowerCase();
      if (a.emailOptIn === true && !reg.email_opt_in_at && same) reg.email_opt_in_at = this.now().toISOString();
      this.checkin(meeting.id, reg.id);
      return outcome;
    }
    const lower = (e: string | null) => (e ?? "").trim().toLowerCase();
    const stopped = email === null ? null : (regs.find((g) => g.emails_stopped_at && lower(g.email) === lower(email))?.emails_stopped_at ?? null);
    const at = this.now().toISOString();
    const id = this.id();
    regs.push({
      id,
      full_name: name,
      phone: `+91 ${mobile!.slice(0, 5)} ${mobile!.slice(5)}`,
      email,
      visit_date: date,
      heard_from: heard,
      consent_at: at,
      alert_status: "pending",
      handled: false,
      created_at: at,
      invited_by: null,
      email_opt_in_at: a.emailOptIn === true && email !== null ? at : null,
      stage: "came",
      came_on: date,
      emails_stopped_at: stopped,
    });
    this.s.guest_email_tokens.push({ registration_id: id, token: randomBytes(32).toString("hex") });
    this.audit(null, "guest_registrations", id, "insert", ["full_name", "phone", "stage", "came_on"]);
    this.checkin(meeting.id, id);
    return "new";
  }

  private checkin(meetingId: string, registrationId: string): void {
    const id = this.id();
    this.s.meeting_guest_checkins.push({ id, meeting_id: meetingId, registration_id: registrationId, checked_in_at: this.now().toISOString() });
    this.audit(null, "meeting_guest_checkins", id, "insert", ["meeting_id", "registration_id", "checked_in_at"]);
    this.store.persist();
  }
}

/** The doors of one signed-in login (auth.uid() = userId). */
export class FakeDaySession extends FakeDay implements DaySessionDoors {
  constructor(
    store: FakeStore,
    private readonly userId: string,
    now: () => Date = () => new Date(),
  ) {
    super(store, now);
  }

  private personId(): string | null {
    return this.s.people.find((p) => p.auth_user_id === this.userId)?.id ?? null;
  }

  private isAdmin(): boolean {
    return this.s.admin_users.some((a) => a.user_id === this.userId);
  }

  private meeting(number: number): FakeMeetingRow {
    const m = this.s.meetings.find((x) => x.number === number);
    if (!m) throw new RoomError("meeting_not_found");
    return m;
  }

  /** As private.room_host. */
  private host(number: number): FakeMeetingRow {
    const m = this.meeting(number);
    if (!this.isAdmin() && !isTmod(this.s, m, this.personId())) throw new RoomError("not_room_host");
    return m;
  }

  /** As private.tool_meeting. */
  private tool(number: number, tool: MeetingTool, write: boolean): FakeMeetingRow {
    const m = this.meeting(number);
    if (this.isAdmin()) return m;
    const person = this.personId();
    if (!(isTmod(this.s, m, person) || (person !== null && roster(this.s, m).some((r) => r.personId === person && r.kind === tool)))) {
      throw new RoomError("not_meeting_role");
    }
    const date = indiaDate(new Date(m.starts_at));
    if (write && (this.today() < date || this.today() > addDays(date, 7))) throw new RoomError("sheet_closed");
    return m;
  }

  async memberCheckIn(code: string): Promise<MemberCheckIn> {
    const person = this.personId();
    if (!person) throw new RoomError("no_linked_person");
    const { meeting } = this.forCheckIn(code);
    const old = this.s.meeting_attendance.find((a) => a.meeting_id === meeting.id && a.person_id === person);
    if (old) return { checkedInAt: old.checked_in_at, already: true };
    const row = { id: this.id(), meeting_id: meeting.id, person_id: person, checked_in_at: this.now().toISOString(), how: "self" as const };
    this.s.meeting_attendance.push(row);
    this.audit(this.userId, "meeting_attendance", row.id, "insert", ["meeting_id", "person_id", "checked_in_at", "how"]);
    this.store.persist();
    return { checkedInAt: row.checked_in_at, already: false };
  }

  async memberMyCheckIn(code: string): Promise<string | null> {
    const r = this.lookup(code);
    const person = this.personId();
    return (r && person && this.s.meeting_attendance.find((a) => a.meeting_id === r.meeting.id && a.person_id === person)?.checked_in_at) || null;
  }

  async attendance(number: number): Promise<Attendance> {
    const m = this.host(number);
    const admin = this.isAdmin();
    const name = (id: string) => this.s.people.find((p) => p.id === id)?.full_name ?? "";
    const rows = this.s.meeting_attendance.filter((a) => a.meeting_id === m.id);
    const guests = this.s.meeting_guest_checkins
      .filter((c) => c.meeting_id === m.id)
      .sort((a, b) => byText(a.checked_in_at, b.checked_in_at) || byText(a.id, b.id))
      .flatMap((c) => {
        const g = this.s.guest_registrations.find((x) => x.id === c.registration_id);
        if (!g) return [];
        const base = { firstName: g.full_name.trim().split(" ")[0], checkedInAt: c.checked_in_at };
        return [admin ? { ...base, registrationId: g.id, fullName: g.full_name, stage: g.stage ?? "registered" } : base];
      });
    const date = indiaDate(new Date(m.starts_at));
    return {
      meetingNumber: m.number,
      indiaDate: date,
      checkInOpen: date === this.today(),
      counts: { members: rows.length, guests: guests.length },
      membersIn: rows
        .map((a) => ({ personId: a.person_id, fullName: name(a.person_id), checkedInAt: a.checked_in_at, how: a.how }))
        .sort((a, b) => byText(a.checkedInAt, b.checkedInAt) || byText(a.fullName.toLowerCase(), b.fullName.toLowerCase())),
      membersNotIn: this.s.people
        .filter((p) => (p.kind ?? "member") === "member" && !rows.some((a) => a.person_id === p.id))
        .map((p) => ({ personId: p.id, fullName: p.full_name }))
        .sort((a, b) => byText(a.fullName.toLowerCase(), b.fullName.toLowerCase()) || byText(a.personId, b.personId)),
      guests,
    };
  }

  async markPresent(number: number, personId: string): Promise<void> {
    const m = this.host(number);
    if (!this.s.people.some((p) => p.id === personId)) invalid("person_id");
    if (!this.isAdmin() && indiaDate(new Date(m.starts_at)) !== this.today()) throw new RoomError("check_in_closed");
    if (this.s.meeting_attendance.some((a) => a.meeting_id === m.id && a.person_id === personId)) return;
    const row = { id: this.id(), meeting_id: m.id, person_id: personId, checked_in_at: this.now().toISOString(), how: "host" as const };
    this.s.meeting_attendance.push(row);
    this.audit(this.userId, "meeting_attendance", row.id, "insert", ["meeting_id", "person_id", "checked_in_at", "how"]);
    this.store.persist();
  }

  async unmarkPresent(number: number, personId: string): Promise<void> {
    const m = this.host(number);
    if (!this.isAdmin()) throw new RoomError("admin_only");
    const row = this.s.meeting_attendance.find((a) => a.meeting_id === m.id && a.person_id === personId);
    if (!row) return;
    this.s.meeting_attendance = this.s.meeting_attendance.filter((a) => a !== row);
    this.audit(this.userId, "meeting_attendance", row.id, "delete", ["meeting_id", "person_id", "checked_in_at", "how"]);
    this.store.persist();
  }

  // Timer -----------------------------------------------------------------------------

  private timerRows(m: FakeMeetingRow): TimerRow[] {
    const ros = roster(this.s, m).filter((r) => r.kind !== null && TIMED.has(r.kind));
    const entries = this.s.timer_entries.filter((e) => e.meeting_id === m.id);
    type Sortable = TimerRow & { ord: number; createdAt: string | null };
    const fromRoles: Sortable[] = ros.map((r) => {
      const e = entries.find((x) => x.source_key === r.sourceKey);
      const kind = r.kind as TimerKind;
      const [g, y, red] = e ? [e.green_seconds, e.yellow_seconds, e.red_seconds] : TIMER_DEFAULTS[kind];
      const d = e?.duration_seconds ?? null;
      return { rowKey: r.sourceKey, entryId: e?.id ?? null, name: e?.name ?? r.name, kind, greenSeconds: g, yellowSeconds: y, redSeconds: red, durationSeconds: d, result: timerResult(d, g, red), added: false, ord: r.ord, createdAt: e?.created_at ?? null };
    });
    const others: Sortable[] = entries
      .filter((e) => e.source_key === null || !ros.some((r) => r.sourceKey === e.source_key))
      .map((e) => ({
        rowKey: e.source_key ?? `entry:${e.id}`,
        entryId: e.id,
        name: e.name,
        kind: e.kind,
        greenSeconds: e.green_seconds,
        yellowSeconds: e.yellow_seconds,
        redSeconds: e.red_seconds,
        durationSeconds: e.duration_seconds,
        result: timerResult(e.duration_seconds, e.green_seconds, e.red_seconds),
        added: e.added_by_timer,
        ord: 3,
        createdAt: e.created_at,
      }));
    return [...fromRoles, ...others]
      .sort(
        (a, b) =>
          KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind) ||
          a.ord - b.ord ||
          (a.createdAt === b.createdAt ? 0 : a.createdAt === null ? -1 : b.createdAt === null ? 1 : byText(a.createdAt, b.createdAt)) ||
          byText(a.name.toLowerCase(), b.name.toLowerCase()) ||
          byText(a.rowKey, b.rowKey),
      )
      .map(withoutSortKeys);
  }

  private sheetMeeting(m: FakeMeetingRow) {
    return { meetingNumber: m.number, title: m.title, startsAt: new Date(m.starts_at).toISOString(), indiaDate: indiaDate(new Date(m.starts_at)) };
  }

  async timerSheet(number: number): Promise<TimerSheet> {
    const m = this.tool(number, "timer", false);
    return { ...this.sheetMeeting(m), rows: this.timerRows(m) };
  }

  async timerSave(number: number, rowKey: string, limits: { green: number; yellow: number; red: number }, duration: number | null): Promise<string> {
    const m = this.tool(number, "timer", true);
    const { green, yellow, red } = limits;
    const inLimit = (v: number) => Number.isInteger(v) && v >= 1 && v <= 3600;
    if (!inLimit(green) || !inLimit(yellow) || !inLimit(red) || green > yellow || yellow > red) invalid("limits");
    if (duration !== null && (!Number.isInteger(duration) || duration < 0 || duration > 7200)) invalid("duration");
    const set = (e: FakeTimerEntryRow) => {
      Object.assign(e, { green_seconds: green, yellow_seconds: yellow, red_seconds: red, duration_seconds: duration });
      this.audit(this.userId, "timer_entries", e.id, "update", ["duration_seconds"]);
      this.store.persist();
      return e.id;
    };
    if (/^entry:[0-9a-f-]{36}$/.test(rowKey)) {
      const e = this.s.timer_entries.find((x) => x.meeting_id === m.id && x.id === rowKey.slice(6));
      return e ? set(e) : invalid("row_key");
    }
    const role = roster(this.s, m).find((r) => r.sourceKey === rowKey && r.kind !== null && TIMED.has(r.kind));
    const old = this.s.timer_entries.find((x) => x.meeting_id === m.id && x.source_key === rowKey);
    if (!role) return old ? set(old) : invalid("row_key");
    if (old) {
      Object.assign(old, { person_id: role.personId, name: role.name, kind: role.kind });
      return set(old);
    }
    const e: FakeTimerEntryRow = {
      id: this.id(), meeting_id: m.id, person_id: role.personId, source_key: rowKey, name: role.name, kind: role.kind as TimerKind,
      green_seconds: green, yellow_seconds: yellow, red_seconds: red, duration_seconds: duration, added_by_timer: false, created_at: this.now().toISOString(),
    };
    this.s.timer_entries.push(e);
    this.audit(this.userId, "timer_entries", e.id, "insert", ["meeting_id", "name", "kind", "duration_seconds"]);
    this.store.persist();
    return e.id;
  }

  async timerAdd(number: number, name: string, kind: TimerKind): Promise<string> {
    const m = this.tool(number, "timer", true);
    const v = oneLine(name, "name", 100, true)!;
    if (!isTimerKind(kind)) invalid("kind");
    const [g, y, r] = TIMER_DEFAULTS[kind];
    const e: FakeTimerEntryRow = {
      id: this.id(), meeting_id: m.id, person_id: null, source_key: null, name: v, kind,
      green_seconds: g, yellow_seconds: y, red_seconds: r, duration_seconds: null, added_by_timer: true, created_at: this.now().toISOString(),
    };
    this.s.timer_entries.push(e);
    this.audit(this.userId, "timer_entries", e.id, "insert", ["meeting_id", "name", "kind", "added_by_timer"]);
    this.store.persist();
    return e.id;
  }

  async timerRemove(entryId: string): Promise<void> {
    const e = this.s.timer_entries.find((x) => x.id === entryId);
    const m = e && this.s.meetings.find((x) => x.id === e.meeting_id);
    if (!e || !m) throw new RoomError("entry_not_found");
    this.tool(m.number, "timer", true);
    if (!e.added_by_timer) throw new RoomError("not_added_row");
    this.s.timer_entries = this.s.timer_entries.filter((x) => x !== e);
    this.audit(this.userId, "timer_entries", e.id, "delete", ["meeting_id", "name"]);
    this.store.persist();
  }

  // Ah-counter -------------------------------------------------------------------------

  private ahRows(m: FakeMeetingRow): AhRow[] {
    const ros = ahRoster(this.s, m);
    const entries = this.s.ah_counter_entries.filter((e) => e.meeting_id === m.id);
    type Sortable = AhRow & { ord: number; createdAt: string | null };
    const rows: Sortable[] = [
      ...ros.map((r) => {
        const e = entries.find((x) => x.source_key === r.sourceKey);
        return { rowKey: r.sourceKey, entryId: e?.id ?? null, name: e?.name ?? r.name, counts: countsOf(e), added: false, ord: 1, createdAt: e?.created_at ?? null };
      }),
      ...entries
        .filter((e) => e.source_key === null || !ros.some((r) => r.sourceKey === e.source_key))
        .map((e) => ({ rowKey: e.source_key ?? `entry:${e.id}`, entryId: e.id, name: e.name, counts: countsOf(e), added: e.added_by_counter, ord: 2, createdAt: e.created_at })),
    ];
    return rows
      .sort((a, b) => a.ord - b.ord || byText(a.name.toLowerCase(), b.name.toLowerCase()) || byText(a.createdAt ?? "", b.createdAt ?? "") || byText(a.rowKey, b.rowKey))
      .map(withoutSortKeys);
  }

  async ahSheet(number: number): Promise<AhSheet> {
    const m = this.tool(number, "ah_counter", false);
    return { ...this.sheetMeeting(m), rows: this.ahRows(m) };
  }

  async ahBump(number: number, rowKey: string, word: FillerWord, delta: 1 | -1): Promise<FillerCounts> {
    const m = this.tool(number, "ah_counter", true);
    if (!isFillerWord(word)) invalid("word");
    if (delta !== 1 && delta !== -1) invalid("delta");
    let e: FakeAhEntryRow | undefined;
    if (/^entry:[0-9a-f-]{36}$/.test(rowKey)) {
      e = this.s.ah_counter_entries.find((x) => x.meeting_id === m.id && x.id === rowKey.slice(6));
    } else {
      e = this.s.ah_counter_entries.find((x) => x.meeting_id === m.id && x.source_key === rowKey);
      const role = ahRoster(this.s, m).find((r) => r.sourceKey === rowKey);
      if (!e && role) {
        e = { id: this.id(), meeting_id: m.id, person_id: role.personId, source_key: rowKey, name: role.name, ah_count: 0, um_count: 0, er_count: 0, so_count: 0, and_count: 0, like_count: 0, you_know_count: 0, repeat_count: 0, other_count: 0, added_by_counter: false, created_at: this.now().toISOString() };
        this.s.ah_counter_entries.push(e);
        this.audit(this.userId, "ah_counter_entries", e.id, "insert", ["meeting_id", "name", "source_key"]);
      }
    }
    if (!e) return invalid("row_key");
    const column = `${word}_count` as keyof FakeAhEntryRow;
    const next = Math.min(999, Math.max(0, (e[column] as number) + delta));
    if (next !== e[column]) {
      (e as Record<string, unknown>)[column] = next;
      this.audit(this.userId, "ah_counter_entries", e.id, "update", [column]);
    }
    this.store.persist();
    return countsOf(e);
  }

  async ahAdd(number: number, name: string): Promise<string> {
    const m = this.tool(number, "ah_counter", true);
    const v = oneLine(name, "name", 100, true)!;
    const e: FakeAhEntryRow = { id: this.id(), meeting_id: m.id, person_id: null, source_key: null, name: v, ah_count: 0, um_count: 0, er_count: 0, so_count: 0, and_count: 0, like_count: 0, you_know_count: 0, repeat_count: 0, other_count: 0, added_by_counter: true, created_at: this.now().toISOString() };
    this.s.ah_counter_entries.push(e);
    this.audit(this.userId, "ah_counter_entries", e.id, "insert", ["meeting_id", "name", "added_by_counter"]);
    this.store.persist();
    return e.id;
  }

  async ahRemove(entryId: string): Promise<void> {
    const e = this.s.ah_counter_entries.find((x) => x.id === entryId);
    const m = e && this.s.meetings.find((x) => x.id === e.meeting_id);
    if (!e || !m) throw new RoomError("entry_not_found");
    this.tool(m.number, "ah_counter", true);
    if (!e.added_by_counter) throw new RoomError("not_added_row");
    this.s.ah_counter_entries = this.s.ah_counter_entries.filter((x) => x !== e);
    this.audit(this.userId, "ah_counter_entries", e.id, "delete", ["meeting_id", "name"]);
    this.store.persist();
  }

  // Grammarian ----------------------------------------------------------------------------

  /** As private.meeting_word. */
  private word(m: FakeMeetingRow): GrammarWord | null {
    const w = this.s.grammarian_words.find((x) => x.meeting_id === m.id);
    if (w) return { word: w.word, meaning: w.meaning, example: w.example, fromBooking: false };
    if ((m.role_booking ?? "t360") !== "site") return null;
    const slot = this.s.meeting_role_slots
      .filter((x) => x.meeting_id === m.id && meetingDayKind(x.role_name) === "grammarian" && (x.word ?? "").trim() !== "")
      .sort((a, b) => byText(a.id, b.id))[0];
    return slot ? { word: slot.word!, meaning: null, example: null, fromBooking: true } : null;
  }

  private grammarRows(m: FakeMeetingRow): GrammarRow[] {
    const ros = ahRoster(this.s, m);
    const entries = this.s.grammarian_entries.filter((e) => e.meeting_id === m.id);
    type Sortable = GrammarRow & { ord: number; createdAt: string | null };
    const fields = (e: FakeGrammarEntryRow | undefined) => ({ wordUses: e?.word_uses ?? 0, goodUse: e?.good_use ?? null, toImprove: e?.to_improve ?? null });
    const rows: Sortable[] = [
      ...ros.map((r) => {
        const e = entries.find((x) => x.source_key === r.sourceKey);
        return { rowKey: r.sourceKey, entryId: e?.id ?? null, name: e?.name ?? r.name, ...fields(e), added: false, ord: 1, createdAt: e?.created_at ?? null };
      }),
      ...entries
        .filter((e) => e.source_key === null || !ros.some((r) => r.sourceKey === e.source_key))
        .map((e) => ({ rowKey: e.source_key ?? `entry:${e.id}`, entryId: e.id, name: e.name, ...fields(e), added: e.added_by_grammarian, ord: 2, createdAt: e.created_at })),
    ];
    return rows
      .sort((a, b) => a.ord - b.ord || byText(a.name.toLowerCase(), b.name.toLowerCase()) || byText(a.createdAt ?? "", b.createdAt ?? "") || byText(a.rowKey, b.rowKey))
      .map(withoutSortKeys);
  }

  async grammarSheet(number: number): Promise<GrammarSheet> {
    const m = this.tool(number, "grammarian", false);
    return { ...this.sheetMeeting(m), word: this.word(m), rows: this.grammarRows(m) };
  }

  async grammarWordSave(number: number, w: { word: string; meaning: string | null; example: string | null }): Promise<void> {
    const m = this.tool(number, "grammarian", true);
    const word = oneLine(w.word, "word_of_day", 50, true)!;
    const meaning = oneLine(w.meaning, "meaning", 200, false);
    const example = oneLine(w.example, "example", 200, false);
    const old = this.s.grammarian_words.find((x) => x.meeting_id === m.id);
    if (!old) {
      const row = { id: this.id(), meeting_id: m.id, word, meaning, example };
      this.s.grammarian_words.push(row);
      this.audit(this.userId, "grammarian_words", row.id, "insert", ["meeting_id", "word", "meaning", "example"]);
    } else if (old.word !== word || old.meaning !== meaning || old.example !== example) {
      Object.assign(old, { word, meaning, example });
      this.audit(this.userId, "grammarian_words", old.id, "update", ["word", "meaning", "example"]);
    }
    this.store.persist();
  }

  /** As private.grammarian_entry. */
  private grammarEntry(m: FakeMeetingRow, rowKey: string): FakeGrammarEntryRow {
    let e: FakeGrammarEntryRow | undefined;
    if (/^entry:[0-9a-f-]{36}$/.test(rowKey)) {
      e = this.s.grammarian_entries.find((x) => x.meeting_id === m.id && x.id === rowKey.slice(6));
    } else {
      e = this.s.grammarian_entries.find((x) => x.meeting_id === m.id && x.source_key === rowKey);
      const role = ahRoster(this.s, m).find((r) => r.sourceKey === rowKey);
      if (!e && role) {
        e = { id: this.id(), meeting_id: m.id, person_id: role.personId, source_key: rowKey, name: role.name, word_uses: 0, good_use: null, to_improve: null, added_by_grammarian: false, created_at: this.now().toISOString() };
        this.s.grammarian_entries.push(e);
        this.audit(this.userId, "grammarian_entries", e.id, "insert", ["meeting_id", "name", "source_key"]);
      }
    }
    return e ?? invalid("row_key");
  }

  async grammarBump(number: number, rowKey: string, delta: 1 | -1): Promise<number> {
    const m = this.tool(number, "grammarian", true);
    if (delta !== 1 && delta !== -1) invalid("delta");
    const e = this.grammarEntry(m, rowKey);
    const next = Math.min(99, Math.max(0, e.word_uses + delta));
    if (next !== e.word_uses) {
      e.word_uses = next;
      this.audit(this.userId, "grammarian_entries", e.id, "update", ["word_uses"]);
    }
    this.store.persist();
    return e.word_uses;
  }

  async grammarSave(number: number, rowKey: string, notes: { goodUse: string | null; toImprove: string | null }): Promise<string> {
    const m = this.tool(number, "grammarian", true);
    const good = manyLines(notes.goodUse, "good_use", 300);
    const improve = manyLines(notes.toImprove, "to_improve", 300);
    const e = this.grammarEntry(m, rowKey);
    if (e.good_use !== good || e.to_improve !== improve) {
      Object.assign(e, { good_use: good, to_improve: improve });
      this.audit(this.userId, "grammarian_entries", e.id, "update", ["good_use", "to_improve"]);
    }
    this.store.persist();
    return e.id;
  }

  async grammarAdd(number: number, name: string): Promise<string> {
    const m = this.tool(number, "grammarian", true);
    const v = oneLine(name, "name", 100, true)!;
    const e: FakeGrammarEntryRow = { id: this.id(), meeting_id: m.id, person_id: null, source_key: null, name: v, word_uses: 0, good_use: null, to_improve: null, added_by_grammarian: true, created_at: this.now().toISOString() };
    this.s.grammarian_entries.push(e);
    this.audit(this.userId, "grammarian_entries", e.id, "insert", ["meeting_id", "name", "added_by_grammarian"]);
    this.store.persist();
    return e.id;
  }

  async grammarRemove(entryId: string): Promise<void> {
    const e = this.s.grammarian_entries.find((x) => x.id === entryId);
    const m = e && this.s.meetings.find((x) => x.id === e.meeting_id);
    if (!e || !m) throw new RoomError("entry_not_found");
    this.tool(m.number, "grammarian", true);
    if (!e.added_by_grammarian) throw new RoomError("not_added_row");
    this.s.grammarian_entries = this.s.grammarian_entries.filter((x) => x !== e);
    this.audit(this.userId, "grammarian_entries", e.id, "delete", ["meeting_id", "name"]);
    this.store.persist();
  }

  async myGrammarNotes(): Promise<MyGrammarNotes> {
    const person = this.personId();
    if (!person) return [];
    return this.s.meetings
      .flatMap((m) => {
        const mine = this.s.grammarian_entries
          .filter((g) => g.meeting_id === m.id && g.person_id === person && (g.word_uses > 0 || g.good_use !== null || g.to_improve !== null))
          .sort((a, b) => byText(a.created_at, b.created_at));
        if (mine.length === 0) return [];
        const join = (xs: (string | null)[]) => xs.filter((x): x is string => x !== null).join("\n") || null;
        return [
          {
            meetingNumber: m.number,
            title: m.title,
            startsAt: new Date(m.starts_at).toISOString(),
            word: this.word(m)?.word ?? null,
            wordUses: mine.reduce((n, g) => n + g.word_uses, 0),
            goodUse: join(mine.map((g) => g.good_use)),
            toImprove: join(mine.map((g) => g.to_improve)),
          },
        ];
      })
      .sort((a, b) => byText(b.startsAt, a.startsAt) || b.meetingNumber - a.meetingNumber);
  }

  // Own stats and tools ---------------------------------------------------------------------

  async myStats(): Promise<MyMeetingStats> {
    const person = this.personId();
    if (!person) return [];
    return this.s.meetings
      .flatMap((m) => {
        const timings = this.s.timer_entries
          .filter((t) => t.meeting_id === m.id && t.person_id === person && t.duration_seconds !== null)
          .sort((a, b) => KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind) || byText(a.created_at, b.created_at))
          .map((t) => ({ kind: t.kind, durationSeconds: t.duration_seconds!, greenSeconds: t.green_seconds, yellowSeconds: t.yellow_seconds, redSeconds: t.red_seconds, result: timerResult(t.duration_seconds, t.green_seconds, t.red_seconds)! }));
        const ah = this.s.ah_counter_entries.filter((a) => a.meeting_id === m.id && a.person_id === person);
        if (timings.length === 0 && ah.length === 0) return [];
        let fillers: FillerCounts | null = null;
        if (ah.length > 0) {
          const sum = Object.fromEntries(FILLER_WORDS.map((w) => [w, ah.reduce((n, e) => n + countsOf(e)[w], 0)])) as Record<FillerWord, number>;
          fillers = { ...sum, total: FILLER_WORDS.reduce((n, w) => n + sum[w], 0) };
        }
        return [{ meetingNumber: m.number, title: m.title, startsAt: new Date(m.starts_at).toISOString(), timings, fillers }];
      })
      .sort((a, b) => byText(b.startsAt, a.startsAt) || b.meetingNumber - a.meetingNumber);
  }

  // Recaps and history (src/lib/recap/fake.ts) ------------------------------------------------

  async meetingRecap(number: number): Promise<MeetingRecap> {
    if (!this.userId) throw new RoomError("signed_out");
    const r = recapFromJson(fakeMeetingRecap(this.s, this.host(number), true, this.now()));
    if (!r) throw new RoomError("meeting_not_found");
    return r;
  }

  async myHistory(): Promise<PersonHistory | null> {
    const person = this.personId();
    return person ? historyFromJson(fakePersonHistory(this.s, person, this.now())) : null;
  }

  async memberHistory(personId: string): Promise<PersonHistory> {
    if (!this.isAdmin()) throw new RoomError("signed_out");
    if (!this.s.people.some((p) => p.id === personId)) throw new RoomError("unavailable");
    return historyFromJson(fakePersonHistory(this.s, personId, this.now()))!;
  }

  async roleReport(): Promise<RoleReport> {
    if (!this.isAdmin()) throw new RoomError("signed_out");
    return roleReportFromJson(fakeRoleReport(this.s, this.now()))!;
  }

  async myTools(): Promise<MyMeetingTool[]> {
    const person = this.personId();
    if (!person) return [];
    const today = this.today();
    const out: MyMeetingTool[] = [];
    for (const m of [...this.s.meetings].sort((a, b) => byText(a.starts_at, b.starts_at))) {
      const d = indiaDate(new Date(m.starts_at));
      if (m.status !== "published" || d < addDays(today, -7) || d > addDays(today, 7)) continue;
      const kinds = new Set(roster(this.s, m).filter((r) => r.personId === person).map((r) => r.kind));
      for (const tool of ["ah_counter", "grammarian", "timer"] as const) {
        if (kinds.has(tool)) out.push({ meetingNumber: m.number, startsAt: new Date(m.starts_at).toISOString(), tool });
      }
    }
    return out;
  }
}

/** A sheet row without the keys used only for sorting. */
function withoutSortKeys<R extends { ord: number; createdAt: string | null }>(r: R): Omit<R, "ord" | "createdAt"> {
  const row: Partial<R> = { ...r };
  delete row.ord;
  delete row.createdAt;
  return row as Omit<R, "ord" | "createdAt">;
}
