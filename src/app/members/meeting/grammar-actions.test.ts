import { beforeEach, describe, expect, it, vi } from "vitest";
import { IDLE } from "@/lib/admin/action-state";
import { FakeStore } from "@/lib/forms/backend/fake";
import { ROOM_MESSAGES } from "@/lib/feedback/messages";
import { FakeDaySession } from "@/lib/meeting-day/fake";
import { DAY_MESSAGES } from "@/lib/meeting-day/messages";

/** The Server Actions of the Grammarian's screen. Invented names. */

const runtime = vi.hoisted(() => ({ daySession: vi.fn<() => Promise<unknown>>() }));
vi.mock("@/lib/meeting-day/runtime", () => runtime);
const cache = vi.hoisted(() => ({ revalidatePath: vi.fn() }));
vi.mock("next/cache", () => cache);

import { grammarAddAction, grammarBumpAction, grammarRemoveAction, grammarSaveAction, grammarWordSaveAction } from "./actions";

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
      { id: "00000000-0000-4000-8000-000000000305", meeting_id: MEETING, role_name: "Grammarian", person_id: pid(3), guest_name: null },
    ],
  });
  runtime.daySession.mockResolvedValue({ state: "signed_in", userId: login, doors: new FakeDaySession(store, login, () => NOW) });
  return store;
}

beforeEach(() => vi.clearAllMocks());

const GRAM = AH; // Anu is also this meeting's Grammarian.
const SPEAKER_ROW = "slot:00000000-0000-4000-8000-000000000304";

describe("grammarWordSaveAction", () => {
  it("saves the word, meaning and example, tidied, and refreshes the screen", async () => {
    const store = world(GRAM);
    const r = await grammarWordSaveAction(106, IDLE, form({ word: "  Immerse ", meaning: "To involve  deeply", example: "" }));
    expect(r).toMatchObject({ status: "ok", message: "Word of the day saved." });
    expect(store.state.grammarian_words).toMatchObject([{ word: "Immerse", meaning: "To involve deeply", example: null }]);
    expect(cache.revalidatePath).toHaveBeenCalledWith("/members/meeting/106/grammarian");
  });

  it("checks the word and lengths before calling the database", async () => {
    world(GRAM);
    expect(await grammarWordSaveAction(106, IDLE, form({ word: " " }))).toMatchObject({ status: "error", message: DAY_MESSAGES.wordOfDay, fieldErrors: { word: DAY_MESSAGES.wordOfDay } });
    expect(await grammarWordSaveAction(106, IDLE, form({ word: "Ok", meaning: "m".repeat(201) }))).toMatchObject({ fieldErrors: { meaning: DAY_MESSAGES.meaning } });
    expect(await grammarWordSaveAction(106, IDLE, form({ word: "Ok", example: "e".repeat(201) }))).toMatchObject({ fieldErrors: { example: DAY_MESSAGES.example } });
    expect(runtime.daySession).not.toHaveBeenCalled();
  });

  it("a member with no role is refused in plain words", async () => {
    world(SPEAKER);
    expect(await grammarWordSaveAction(106, IDLE, form({ word: "Immerse" }))).toMatchObject({ status: "error", message: DAY_MESSAGES.notMeetingRole });
  });

  it("signed out", async () => {
    runtime.daySession.mockResolvedValue({ state: "signed_out" });
    expect(await grammarWordSaveAction(106, IDLE, form({ word: "Immerse" }))).toMatchObject({ status: "error", message: ROOM_MESSAGES.signedOut });
  });
});

describe("grammarBumpAction and grammarSaveAction", () => {
  it("a tap adds one to a speaker's uses; notes save on their own and blank clears", async () => {
    const store = world(GRAM);
    expect(await grammarBumpAction(106, SPEAKER_ROW, 1)).toEqual({ ok: true, wordUses: 1 });
    expect(await grammarBumpAction(106, SPEAKER_ROW, 1)).toEqual({ ok: true, wordUses: 2 });
    expect(await grammarSaveAction(106, { rowKey: SPEAKER_ROW, goodUse: "Vivid opening", toImprove: "  " })).toEqual({ ok: true });
    expect(store.state.grammarian_entries).toMatchObject([{ person_id: pid(4), word_uses: 2, good_use: "Vivid opening", to_improve: null }]);
    // A tap refreshes nothing: the screen keeps its own count.
    expect(cache.revalidatePath).not.toHaveBeenCalled();
  });

  it("refuses bad input without calling the database", async () => {
    world(GRAM);
    expect(await grammarBumpAction(106, "drop table", 1)).toEqual({ ok: false, message: DAY_MESSAGES.entryNotFound });
    expect(await grammarBumpAction(106, SPEAKER_ROW, 5 as 1)).toEqual({ ok: false, message: DAY_MESSAGES.entryNotFound });
    expect(await grammarSaveAction(106, { rowKey: "drop table", goodUse: "", toImprove: "" })).toEqual({ ok: false, message: DAY_MESSAGES.entryNotFound });
    expect(await grammarSaveAction(106, { rowKey: SPEAKER_ROW, goodUse: "g".repeat(301), toImprove: "" })).toEqual({ ok: false, message: DAY_MESSAGES.note });
    expect(runtime.daySession).not.toHaveBeenCalled();
  });

  it("a member with no role is refused", async () => {
    world(SPEAKER);
    expect(await grammarBumpAction(106, SPEAKER_ROW, 1)).toEqual({ ok: false, message: DAY_MESSAGES.notMeetingRole });
  });
});

describe("grammarAddAction and grammarRemoveAction", () => {
  it("adds a speaker by hand and removes them", async () => {
    const store = world(GRAM);
    expect(await grammarAddAction(106, IDLE, form({ name: "  Walk  In " }))).toMatchObject({ status: "ok", message: "Added Walk In." });
    const id = store.state.grammarian_entries[0].id;
    expect(await grammarRemoveAction(106, IDLE, form({ entry_id: id }))).toMatchObject({ status: "ok", message: "Row removed." });
    expect(store.state.grammarian_entries).toEqual([]);
    expect(await grammarAddAction(106, IDLE, form({ name: "" }))).toMatchObject({ fieldErrors: { name: DAY_MESSAGES.rowName } });
    expect(await grammarRemoveAction(106, IDLE, form({ entry_id: "nope" }))).toMatchObject({ message: DAY_MESSAGES.entryNotFound });
  });
});
