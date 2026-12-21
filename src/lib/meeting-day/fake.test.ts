import { describe, expect, it } from "vitest";
import { FakeStore, type FakeGuestRow, type FakeMeetingRow, type FakePersonRow, type FakeRoleSlotRow } from "@/lib/forms/backend/fake";
import { isRoomError } from "@/lib/feedback/types";
import { FakeDayGate, FakeDaySession } from "./fake";

/**
 * The fake meeting-day doors copy 20261222090000_meeting_day.sql (the SQL
 * tests are supabase/tests/26_meeting_day_test.sql). Invented names only.
 * The clock: 11:00 AM India time on Sunday 13 Dec 2026, the day of #106.
 */

const SECRET = "test-gate";
const CODE = "0123456789abcdef";
const LATE_CODE = "fedcba9876543210";
const MEETING = "00000000-0000-4000-8000-000000000106";
const LATE = "00000000-0000-4000-8000-000000000105";
const NOW = new Date("2026-12-13T05:30:00.000Z");
const pid = (n: number) => `00000000-0000-4000-8000-0000000001${String(n).padStart(2, "0")}`;
const uid = (n: number) => `00000000-0000-4000-8000-0000000002${String(n).padStart(2, "0")}`;

function person(n: number, name: string, login: number | null = null, kind: FakePersonRow["kind"] = "member"): FakePersonRow {
  return { id: pid(n), full_name: name, bio: null, photo_path: null, phone: null, email: null, consent_profile: false, consent_photo: false, consent_phone: false, consent_email: false, kind, auth_user_id: login === null ? null : uid(login) };
}
const meeting = (id: string, number: number, starts_at: string): FakeMeetingRow => ({
  id, number, title: `Meeting #${number}`, theme: null, starts_at, ends_at: null, status: "published", kind: "regular", venue_override: null, agenda: null, role_booking: "site",
});
const slot = (n: number, role_name: string, person_id: string | null, guest_name: string | null = null, meeting_id = MEETING): FakeRoleSlotRow => ({
  id: `00000000-0000-4000-8000-0000000003${String(n).padStart(2, "0")}`, meeting_id, role_name, person_id, guest_name,
});
const guest = (n: number, full_name: string, phone: string, visit_date: string, extra: Partial<FakeGuestRow> = {}): FakeGuestRow => ({
  id: `00000000-0000-4000-8000-0000000004${String(n).padStart(2, "0")}`, full_name, phone, email: null, visit_date, heard_from: null,
  consent_at: "2026-12-10T00:00:00.000Z", alert_status: "sent", created_at: "2026-12-10T00:00:00.000Z", stage: "registered", ...extra,
});

function setup() {
  const store = new FakeStore(null, {
    meetings: [meeting(MEETING, 106, "2026-12-13T04:30:00.000Z"), meeting(LATE, 105, "2026-12-06T04:30:00.000Z")],
    people: [person(1, "Asha Testperson", 1), person(2, "Bala Placeholder", 2), person(3, "Chitra Hiddenname", 3), person(4, "Dev Chiefguest", null, "guest_of_honour"), person(5, "Ezhil Sample", 5, "alumni")],
    admin_users: [{ user_id: uid(9), added_by: null, created_at: "2026-11-01T00:00:00.000Z" }],
    meeting_rooms: [
      { meeting_id: MEETING, code: CODE, voting_status: "not_open", voting_opened_at: null, voting_closed_at: null },
      { meeting_id: LATE, code: LATE_CODE, voting_status: "not_open", voting_opened_at: null, voting_closed_at: null },
    ],
    meeting_role_slots: [
      slot(1, "Toastmaster of the Day", pid(2)),
      slot(2, "Prepared Speaker 1", pid(1)),
      slot(3, "Ice Breaker Speech 1", null, "Nila Visitor"),
      slot(4, "Evaluator 1", null, "Kiran Evalguest"),
      slot(5, "General Evaluator", pid(4)),
      slot(6, "Table Topics Speaker 1", null, "Tara Topicsguest"),
      slot(7, "Timer", pid(5)),
      slot(8, "Ah Counter", pid(3)),
      slot(9, "Grammarian", null),
      slot(10, "Toastmaster of the Day", pid(2), null, LATE),
    ],
    vote_candidates: [
      { id: "00000000-0000-4000-8000-000000000501", meeting_id: MEETING, category: "best_table_topics", name: "Uma Topicscand", person_id: null },
      { id: "00000000-0000-4000-8000-000000000502", meeting_id: MEETING, category: "best_table_topics", name: "tara topicsguest", person_id: null },
    ],
    guest_registrations: [
      guest(1, "Priya Guesttest", "+91 98765 00001", "2026-12-13", { email: "priya@example.test" }),
      guest(2, "Ravi Earliertest", "098765-00002", "2026-11-29", { stage: "came", came_on: "2026-11-29" }),
    ],
  });
  const gate = new FakeDayGate(store, SECRET, () => NOW);
  const as = (login: number) => new FakeDaySession(store, uid(login), () => NOW);
  return { store, gate, as, asha: as(1), tmod: as(2), ah: as(3), timer: as(5), admin: as(9), stranger: as(7) };
}

async function reason(p: Promise<unknown>): Promise<string> {
  try {
    await p;
    return "ok";
  } catch (e) {
    if (isRoomError(e)) return e.detail ? `${e.reason}:${e.detail}` : e.reason;
    throw e;
  }
}

const checkIn = (t: ReturnType<typeof setup>, fullName: string, phone: string, extra: Partial<{ code: string; email: string | null; emailOptIn: boolean; consent: boolean; ipHash: string; gateSecret: string }> = {}) =>
  t.gate.roomGuestCheckIn({ gateSecret: SECRET, ipHash: "ip-1", code: CODE, fullName, phone, email: null, heardFrom: "WhatsApp", consent: true, emailOptIn: false, ...extra });

describe("member check-in", () => {
  it("one tap, then tapping again keeps the first time", async () => {
    const t = setup();
    expect(await t.asha.memberMyCheckIn(CODE)).toBeNull();
    const first = await t.asha.memberCheckIn(CODE);
    expect(first.already).toBe(false);
    const again = await t.asha.memberCheckIn(CODE);
    expect(again).toEqual({ checkedInAt: first.checkedInAt, already: true });
    expect(await t.asha.memberMyCheckIn(CODE)).toBe(first.checkedInAt);
    expect(t.store.state.meeting_attendance.filter((a) => a.meeting_id === MEETING)).toHaveLength(1);
  });
  it("only on the India date; a login with no person is refused", async () => {
    const t = setup();
    expect(await reason(t.asha.memberCheckIn(LATE_CODE))).toBe("check_in_closed");
    expect(await reason(t.stranger.memberCheckIn(CODE))).toBe("no_linked_person");
    expect(await reason(t.asha.memberCheckIn("0000000000000000"))).toBe("room_not_found");
  });
});

describe("guest check-in", () => {
  it("matches a registration for today: Came; the same mobile again: already", async () => {
    const t = setup();
    expect(await checkIn(t, "Priya G", "98765 00001")).toBe("came");
    const g = t.store.state.guest_registrations.find((x) => x.full_name === "Priya Guesttest")!;
    expect([g.stage, g.came_on]).toEqual(["came", "2026-12-13"]);
    expect(await checkIn(t, "Priya Guesttest", "+91 98765 00001")).toBe("already");
    expect(t.store.state.meeting_guest_checkins).toHaveLength(1);
  });
  it("an earlier guest who came: Came again", async () => {
    const t = setup();
    expect(await checkIn(t, "Ravi E", "9876500002")).toBe("came_again");
    const g = t.store.state.guest_registrations.find((x) => x.full_name === "Ravi Earliertest")!;
    expect([g.stage, g.came_again_on, g.came_on]).toEqual(["came_again", "2026-12-13", "2026-11-29"]);
  });
  it("an unknown mobile: a new registration at Came with consent and opt-in", async () => {
    const t = setup();
    expect(await checkIn(t, "Walkin Guesttest", "98765 00004", { email: "walkin@example.test", emailOptIn: true })).toBe("new");
    const g = t.store.state.guest_registrations.find((x) => x.full_name === "Walkin Guesttest")!;
    expect(g).toMatchObject({ phone: "+91 98765 00004", email: "walkin@example.test", stage: "came", came_on: "2026-12-13", visit_date: "2026-12-13", heard_from: "WhatsApp" });
    expect(g.email_opt_in_at).toBeTruthy();
    expect(t.store.state.guest_email_tokens.some((x) => x.registration_id === g.id)).toBe(true);
  });
  it("checks the gate, the inputs, the day and the hourly limit", async () => {
    const t = setup();
    expect(await reason(checkIn(t, "X", "9876500009", { gateSecret: "wrong" }))).toBe("gate");
    expect(await reason(checkIn(t, "X", "12345"))).toBe("invalid_input:phone");
    expect(await reason(checkIn(t, "X", "9876500009", { consent: false }))).toBe("invalid_input:consent");
    expect(await reason(checkIn(t, " ", "9876500009"))).toBe("invalid_input:full_name");
    expect(await reason(checkIn(t, "X", "9876500009", { code: LATE_CODE }))).toBe("check_in_closed");
    for (let i = 0; i < 30; i++) t.store.state.form_rate_limits.push({ form: "guest_check_in", ip_hash: "ip-full", created_at: NOW.toISOString() });
    expect(await reason(checkIn(t, "X", "9876500009", { ipHash: "ip-full" }))).toBe("rate_limited");
  });
});

describe("host attendance", () => {
  it("the TMOD sees counts, members in and not in, and guests by first name; marks present once", async () => {
    const t = setup();
    await t.asha.memberCheckIn(CODE);
    await checkIn(t, "Priya G", "98765 00001");
    expect(await reason(t.asha.attendance(106))).toBe("not_room_host");
    const a = await t.tmod.attendance(106);
    expect(a.counts).toEqual({ members: 1, guests: 1 });
    expect(a.membersIn.map((m) => [m.fullName, m.how])).toEqual([["Asha Testperson", "self"]]);
    expect(a.membersNotIn.map((m) => m.fullName)).toEqual(["Bala Placeholder", "Chitra Hiddenname"]);
    expect(a.guests).toEqual([{ firstName: "Priya", checkedInAt: NOW.toISOString() }]);
    await t.tmod.markPresent(106, pid(3));
    await t.tmod.markPresent(106, pid(3));
    expect(t.store.state.meeting_attendance.filter((x) => x.person_id === pid(3))).toMatchObject([{ how: "host" }]);
    expect(await reason(t.tmod.markPresent(105, pid(3)))).toBe("check_in_closed");
    expect(await reason(t.tmod.unmarkPresent(106, pid(3)))).toBe("admin_only");
    expect(await reason(t.tmod.markPresent(106, pid(77)))).toBe("invalid_input:person_id");
  });
  it("an admin sees guests' full names and stage, marks any day and unmarks (audited)", async () => {
    const t = setup();
    await checkIn(t, "Priya G", "98765 00001");
    expect((await t.admin.attendance(106)).guests[0]).toMatchObject({ firstName: "Priya", fullName: "Priya Guesttest", stage: "came" });
    await t.admin.markPresent(105, pid(1));
    await t.admin.markPresent(106, pid(3));
    await t.admin.unmarkPresent(106, pid(3));
    expect(t.store.state.meeting_attendance.map((x) => x.meeting_id)).toEqual([LATE]);
    expect(t.store.state.audit_log.filter((x) => x.table_name === "meeting_attendance").map((x) => [x.action, x.actor])).toEqual([
      ["insert", uid(9)],
      ["insert", uid(9)],
      ["delete", uid(9)],
    ]);
  });
});

describe("timer sheet", () => {
  it("rows from the roles and the Table Topics ballot, in running order, with default limits", async () => {
    const t = setup();
    expect(await reason(t.asha.timerSheet(106))).toBe("not_meeting_role");
    expect(await reason(t.ah.timerSheet(106))).toBe("not_meeting_role");
    const s = await t.timer.timerSheet(106);
    expect(s.rows.map((r) => [r.name, r.kind, r.greenSeconds, r.redSeconds])).toEqual([
      ["Nila Visitor", "ice_breaker", 240, 360],
      ["Asha Testperson", "speech", 300, 420],
      ["Tara Topicsguest", "table_topics", 60, 120],
      ["Uma Topicscand", "table_topics", 60, 120],
      ["Kiran Evalguest", "evaluator", 120, 180],
      ["Dev Chiefguest", "general_evaluator", 240, 360],
    ]);
    expect((await t.tmod.timerSheet(106)).rows).toHaveLength(6);
  });
  it("saves a time (7:41 is Over), updates the same entry, adds and removes rows", async () => {
    const t = setup();
    const asha = (await t.timer.timerSheet(106)).rows.find((r) => r.name === "Asha Testperson")!;
    const id = await t.timer.timerSave(106, asha.rowKey, { green: 300, yellow: 360, red: 420 }, 461);
    expect((await t.timer.timerSheet(106)).rows.find((r) => r.name === "Asha Testperson")).toMatchObject({ entryId: id, durationSeconds: 461, result: "over" });
    expect(await t.timer.timerSave(106, asha.rowKey, { green: 300, yellow: 360, red: 420 }, 372)).toBe(id);
    expect(await reason(t.timer.timerSave(106, asha.rowKey, { green: 400, yellow: 360, red: 420 }, 10))).toBe("invalid_input:limits");
    expect(await reason(t.timer.timerSave(106, asha.rowKey, { green: 300, yellow: 360, red: 420 }, -1))).toBe("invalid_input:duration");
    expect(await reason(t.timer.timerSave(106, "slot:00000000-0000-4000-8000-000000000307", { green: 60, yellow: 90, red: 120 }, 10))).toBe("invalid_input:row_key");
    const added = await t.timer.timerAdd(106, "  Late   Topicsguest ", "table_topics");
    expect((await t.timer.timerSheet(106)).rows.find((r) => r.name === "Late Topicsguest")).toMatchObject({ added: true, redSeconds: 120, rowKey: `entry:${added}` });
    expect(await reason(t.timer.timerRemove(id))).toBe("not_added_row");
    await t.timer.timerRemove(added);
    expect((await t.timer.timerSheet(106)).rows).toHaveLength(6);
    expect(await reason(t.tmod.timerAdd(105, "Early", "speech"))).toBe("ok");
    expect(t.store.state.audit_log.some((x) => x.table_name === "timer_entries" && x.actor === uid(5))).toBe(true);
  });
});

describe("ah-counter sheet", () => {
  it("everyone who speaks once; taps add, the minus takes off, never below zero", async () => {
    const t = setup();
    expect(await reason(t.timer.ahSheet(106))).toBe("not_meeting_role");
    const s = await t.ah.ahSheet(106);
    expect(s.rows.map((r) => r.name)).toEqual(["Asha Testperson", "Bala Placeholder", "Chitra Hiddenname", "Dev Chiefguest", "Ezhil Sample", "Kiran Evalguest", "Nila Visitor", "Tara Topicsguest", "Uma Topicscand"]);
    const key = s.rows[0].rowKey;
    for (const w of ["ah", "ah", "ah", "um", "um", "you_know"] as const) await t.ah.ahBump(106, key, w, 1);
    await t.ah.ahBump(106, key, "you_know", -1);
    const c = await t.ah.ahBump(106, key, "you_know", -1);
    expect(c).toMatchObject({ ah: 3, um: 2, you_know: 0, total: 5 });
    expect(await reason(t.ah.ahBump(106, "slot:00000000-0000-4000-8000-000000000000", "ah", 1))).toBe("invalid_input:row_key");
    const added = await t.ah.ahAdd(106, "Walkin Speaker");
    await t.ah.ahBump(106, `entry:${added}`, "so", 1);
    expect((await t.ah.ahSheet(106)).rows.find((r) => r.name === "Walkin Speaker")).toMatchObject({ added: true, counts: { so: 1, total: 1 } });
    expect(await reason(t.ah.ahRemove((await t.ah.ahSheet(106)).rows[0].entryId!))).toBe("not_added_row");
    await t.ah.ahRemove(added);
    expect((await t.ah.ahSheet(106)).rows).toHaveLength(9);
  });
});

describe("own stats, tools and not in time", () => {
  it("a member sees only their own rows; role holders get their tools", async () => {
    const t = setup();
    const timerRows = (await t.timer.timerSheet(106)).rows;
    await t.timer.timerSave(106, timerRows.find((r) => r.name === "Asha Testperson")!.rowKey, { green: 300, yellow: 360, red: 420 }, 372);
    const ahKey = (await t.ah.ahSheet(106)).rows[0].rowKey;
    await t.ah.ahBump(106, ahKey, "ah", 1);
    const stats = await t.asha.myStats();
    expect(stats).toHaveLength(1);
    expect(stats[0]).toMatchObject({ meetingNumber: 106, timings: [{ kind: "speech", durationSeconds: 372, result: "within" }], fillers: { ah: 1, total: 1 } });
    expect(await t.tmod.myStats()).toEqual([]);
    expect(await t.timer.myTools()).toEqual([{ meetingNumber: 106, startsAt: "2026-12-13T04:30:00.000Z", tool: "timer" }]);
    expect(await t.ah.myTools()).toEqual([{ meetingNumber: 106, startsAt: "2026-12-13T04:30:00.000Z", tool: "ah_counter" }]);
    expect(await t.asha.myTools()).toEqual([]);
  });
  it("tags Not in time by person or by name, in the matching category only", async () => {
    const t = setup();
    const rows = (await t.timer.timerSheet(106)).rows;
    const save = (name: string, d: number) => {
      const r = rows.find((x) => x.name === name)!;
      return t.timer.timerSave(106, r.rowKey, { green: r.greenSeconds, yellow: r.yellowSeconds, red: r.redSeconds }, d);
    };
    await save("Asha Testperson", 500);
    await save("Nila Visitor", 100);
    await save("Kiran Evalguest", 150);
    const { notInTime } = await import("./fake");
    const s = t.store.state;
    expect(notInTime(s, MEETING, "best_speaker", "Asha Testperson", pid(1))).toBe(true);
    expect(notInTime(s, MEETING, "best_speaker", "NILA visitor", null)).toBe(true);
    expect(notInTime(s, MEETING, "best_evaluator", "Kiran Evalguest", null)).toBe(false);
    expect(notInTime(s, MEETING, "best_table_topics", "Asha Testperson", pid(1))).toBe(false);
  });
});
