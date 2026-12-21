import { beforeEach, describe, expect, it, vi } from "vitest";
import { IDLE } from "@/lib/admin/action-state";
import { FakeStore } from "@/lib/forms/backend/fake";
import { ROOM_MESSAGES } from "@/lib/feedback/messages";
import { FakeDaySession } from "@/lib/meeting-day/fake";
import { DAY_MESSAGES } from "@/lib/meeting-day/messages";

/** The Server Actions of the attendance panel and the Timer's and Ah-Counter's screens. Invented names. */

const runtime = vi.hoisted(() => ({ daySession: vi.fn<() => Promise<unknown>>() }));
vi.mock("@/lib/meeting-day/runtime", () => runtime);
const cache = vi.hoisted(() => ({ revalidatePath: vi.fn() }));
vi.mock("next/cache", () => cache);

import {
  ahAddAction,
  ahBumpAction,
  ahRemoveAction,
  markPresentAction,
  timerAddAction,
  timerRemoveAction,
  timerSaveAction,
  unmarkPresentAction,
} from "./actions";

const MEETING = "00000000-0000-4000-8000-000000000106";
const TMOD = "00000000-0000-4000-8000-000000000201";
const TIMER = "00000000-0000-4000-8000-000000000202";
const AH = "00000000-0000-4000-8000-000000000203";
const SPEAKER = "00000000-0000-4000-8000-000000000204";
const ADMIN = "00000000-0000-4000-8000-000000000209";
const pid = (n: number) => `00000000-0000-4000-8000-0000000001${String(n).padStart(2, "0")}`;
const NOW = new Date("2026-12-13T05:30:00.000Z");
const form = (v: Record<string, string>) => {
  const fd = new FormData();
  for (const [k, val] of Object.entries(v)) fd.set(k, val);
  return fd;
};
const person = (n: number, name: string, login: string) => ({
  id: pid(n), full_name: name, bio: null, photo_path: null, phone: null, email: null, consent_profile: false, consent_photo: false, consent_phone: false, consent_email: false, auth_user_id: login,
});

function world(login: string) {
  const store = new FakeStore(null, {
    meetings: [{ id: MEETING, number: 106, title: "Meeting #106", theme: null, starts_at: "2026-12-13T04:30:00.000Z", ends_at: null, status: "published", kind: "regular", venue_override: null, agenda: null, role_booking: "site" }],
    people: [person(1, "Tara Tmodtest", TMOD), person(2, "Tim Timertest", TIMER), person(3, "Anu Ahtest", AH), person(4, "Sam Speakertest", SPEAKER)],
    admin_users: [{ user_id: ADMIN, added_by: null, created_at: "2026-01-01T00:00:00.000Z" }],
    meeting_rooms: [{ meeting_id: MEETING, code: "0123456789abcdef", voting_status: "not_open", voting_opened_at: null, voting_closed_at: null }],
    meeting_role_slots: [
      { id: "00000000-0000-4000-8000-000000000301", meeting_id: MEETING, role_name: "Toastmaster of the Day", person_id: pid(1), guest_name: null },
      { id: "00000000-0000-4000-8000-000000000302", meeting_id: MEETING, role_name: "Timer", person_id: pid(2), guest_name: null },
      { id: "00000000-0000-4000-8000-000000000303", meeting_id: MEETING, role_name: "Ah Counter", person_id: pid(3), guest_name: null },
      { id: "00000000-0000-4000-8000-000000000304", meeting_id: MEETING, role_name: "Prepared Speaker 1", person_id: pid(4), guest_name: null },
    ],
  });
  runtime.daySession.mockResolvedValue({ state: "signed_in", userId: login, doors: new FakeDaySession(store, login, () => NOW) });
  return store;
}

beforeEach(() => vi.clearAllMocks());

describe("attendance actions", () => {
  it("the TMOD marks a member present; the panel page is refreshed", async () => {
    const store = world(TMOD);
    expect(await markPresentAction(106, IDLE, form({ person_id: pid(4) }))).toMatchObject({ status: "ok", message: "Marked Sam Speakertest present." });
    expect(store.state.meeting_attendance).toHaveLength(1);
    expect(store.state.meeting_attendance[0]).toMatchObject({ person_id: pid(4), how: "host" });
    expect(cache.revalidatePath).toHaveBeenCalledWith("/members/host/106");
  });

  it("only an admin takes someone off", async () => {
    world(TMOD);
    await markPresentAction(106, IDLE, form({ person_id: pid(4) }));
    expect(await unmarkPresentAction(106, IDLE, form({ person_id: pid(4) }))).toMatchObject({ status: "error", message: DAY_MESSAGES.adminOnly });
    const store = world(ADMIN);
    await markPresentAction(106, IDLE, form({ person_id: pid(4) }));
    expect(await unmarkPresentAction(106, IDLE, form({ person_id: pid(4) }))).toMatchObject({ status: "ok" });
    expect(store.state.meeting_attendance).toHaveLength(0);
  });

  it("refuses a bad person id, a bad number, and a signed-out login", async () => {
    world(TMOD);
    expect((await markPresentAction(106, IDLE, form({ person_id: "x" }))).status).toBe("error");
    expect(await markPresentAction(0, IDLE, form({ person_id: pid(4) }))).toMatchObject({ message: ROOM_MESSAGES.meetingNotFound });
    runtime.daySession.mockResolvedValue({ state: "signed_out" });
    expect(await markPresentAction(106, IDLE, form({ person_id: pid(4) }))).toMatchObject({ message: ROOM_MESSAGES.signedOut });
  });
});

describe("timer actions", () => {
  it("the Timer saves a time against a prefilled row", async () => {
    const store = world(TIMER);
    const r = await timerSaveAction(106, { rowKey: "slot:00000000-0000-4000-8000-000000000304", green: 300, yellow: 360, red: 420, duration: 461 });
    expect(r).toMatchObject({ ok: true });
    expect(store.state.timer_entries[0]).toMatchObject({ name: "Sam Speakertest", duration_seconds: 461 });
  });

  it("checks limits and the time before the door", async () => {
    world(TIMER);
    expect(await timerSaveAction(106, { rowKey: "slot:x", green: 400, yellow: 300, red: 420, duration: 10 })).toEqual({ ok: false, message: DAY_MESSAGES.limits });
    expect(await timerSaveAction(106, { rowKey: "slot:x", green: 300, yellow: 360, red: 420, duration: 99999 })).toEqual({ ok: false, message: DAY_MESSAGES.duration });
  });

  it("adds and removes a row by hand", async () => {
    const store = world(TIMER);
    expect(await timerAddAction(106, IDLE, form({ name: "Walkin Topicstest", kind: "table_topics" }))).toMatchObject({ status: "ok" });
    const id = store.state.timer_entries[0]!.id;
    expect(await timerAddAction(106, IDLE, form({ name: "", kind: "table_topics" }))).toMatchObject({ status: "error", fieldErrors: { name: DAY_MESSAGES.rowName } });
    expect(await timerAddAction(106, IDLE, form({ name: "X", kind: "keynote" }))).toMatchObject({ status: "error", message: DAY_MESSAGES.chooseKind });
    expect(await timerRemoveAction(106, IDLE, form({ entry_id: id }))).toMatchObject({ status: "ok" });
    expect(store.state.timer_entries).toHaveLength(0);
  });

  it("a member with no role on the meeting is refused", async () => {
    world(SPEAKER);
    expect(await timerSaveAction(106, { rowKey: "slot:00000000-0000-4000-8000-000000000304", green: 300, yellow: 360, red: 420, duration: 10 })).toEqual({ ok: false, message: DAY_MESSAGES.notMeetingRole });
  });
});

describe("ah-counter actions", () => {
  it("a tap adds one and returns the row's counts; minus takes one off", async () => {
    world(AH);
    const key = "slot:00000000-0000-4000-8000-000000000304";
    expect(await ahBumpAction(106, key, "um", 1)).toMatchObject({ ok: true, counts: { um: 1, total: 1 } });
    expect(await ahBumpAction(106, key, "um", 1)).toMatchObject({ ok: true, counts: { um: 2, total: 2 } });
    expect(await ahBumpAction(106, key, "um", -1)).toMatchObject({ ok: true, counts: { um: 1, total: 1 } });
    expect(await ahBumpAction(106, key, "nope" as never, 1)).toMatchObject({ ok: false });
    expect(await ahBumpAction(106, key, "um", 5 as never)).toMatchObject({ ok: false });
  });

  it("adds and removes a row by hand", async () => {
    const store = world(AH);
    expect(await ahAddAction(106, IDLE, form({ name: "Walkin Ahtest" }))).toMatchObject({ status: "ok" });
    const id = store.state.ah_counter_entries[0]!.id;
    expect(await ahRemoveAction(106, IDLE, form({ entry_id: id }))).toMatchObject({ status: "ok" });
  });
});
