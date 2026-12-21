import { describe, expect, it, vi } from "vitest";
import { FakeStore } from "@/lib/forms/backend/fake";
import { isRoomError } from "@/lib/feedback/types";
import { FakeDaySession } from "./fake";
import { SupabaseDaySession } from "./supabase";

/**
 * The Grammarian's doors: the fake copy of 20261223090000_grammarian.sql
 * (who may, the word from the booking, rows, notes, own notes, tool links)
 * and the real adapter's parameter names. Invented names only.
 */

const MEETING = "00000000-0000-4000-8000-000000000130";
const OLD = "00000000-0000-4000-8000-000000000120";
const GRAM = "00000000-0000-4000-8000-000000000201";
const TMOD = "00000000-0000-4000-8000-000000000202";
const SPEAKER = "00000000-0000-4000-8000-000000000203";
const OTHER = "00000000-0000-4000-8000-000000000204";
const ADMIN = "00000000-0000-4000-8000-000000000209";
const pid = (n: number) => `00000000-0000-4000-8000-0000000001${String(n).padStart(2, "0")}`;
const slot = (n: number) => `00000000-0000-4000-8000-0000000003${String(n).padStart(2, "0")}`;
const NOW = new Date("2026-12-13T05:30:00.000Z");
const person = (n: number, name: string, login: string | null) => ({
  id: pid(n), full_name: name, bio: null, photo_path: null, phone: null, email: null, consent_profile: false, consent_photo: false, consent_phone: false, consent_email: false, auth_user_id: login,
});
const meeting = (id: string, number: number, startsAt: string) => ({
  id, number, title: `Meeting #${number}`, theme: null, starts_at: startsAt, ends_at: null, status: "published" as const, kind: "regular" as const, venue_override: null, agenda: null, role_booking: "site" as const,
});

function world() {
  return new FakeStore(null, {
    meetings: [meeting(MEETING, 130, "2026-12-13T04:30:00.000Z"), meeting(OLD, 120, "2026-12-01T04:30:00.000Z")],
    people: [person(1, "Gita Gramtest", GRAM), person(2, "Tara Tmodtest", TMOD), person(3, "Sam Speakertest", SPEAKER), person(4, "Olu Othertest", OTHER)],
    admin_users: [{ user_id: ADMIN, added_by: null, created_at: "2026-01-01T00:00:00.000Z" }],
    meeting_role_slots: [
      { id: slot(1), meeting_id: MEETING, role_name: "Toastmaster of the Day", person_id: pid(2), guest_name: null },
      { id: slot(2), meeting_id: MEETING, role_name: "Grammarian", person_id: pid(1), guest_name: null, word: "Immerse" },
      { id: slot(3), meeting_id: MEETING, role_name: "Prepared Speaker 1", person_id: pid(3), guest_name: null },
      { id: slot(4), meeting_id: MEETING, role_name: "Evaluator 1", person_id: null, guest_name: "Kiran Guesttest" },
      { id: slot(5), meeting_id: OLD, role_name: "Grammarian", person_id: pid(1), guest_name: null },
    ],
  });
}
const as = (store: FakeStore, login: string) => new FakeDaySession(store, login, () => NOW);
const reason = (p: Promise<unknown>) => p.then(() => "none", (e) => (isRoomError(e) ? `${e.reason}${e.detail ? `:${e.detail}` : ""}` : String(e)));

describe("FakeDaySession: the Grammarian's sheet", () => {
  it("opens for the Grammarian, the TMOD and an admin; refuses anyone else", async () => {
    const s = world();
    expect((await as(s, GRAM).grammarSheet(130)).meetingNumber).toBe(130);
    expect((await as(s, TMOD).grammarSheet(130)).meetingNumber).toBe(130);
    expect((await as(s, ADMIN).grammarSheet(130)).meetingNumber).toBe(130);
    expect(await reason(as(s, SPEAKER).grammarSheet(130))).toBe("not_meeting_role");
    expect(await reason(as(s, OTHER).grammarSheet(130))).toBe("not_meeting_role");
    expect(await reason(as(s, GRAM).grammarSheet(999))).toBe("meeting_not_found");
  });

  it("shows the booked word until one is saved, and everyone with a role once", async () => {
    const s = world();
    const sheet = await as(s, GRAM).grammarSheet(130);
    expect(sheet.word).toEqual({ word: "Immerse", meaning: null, example: null, fromBooking: true });
    expect(sheet.rows.map((r) => r.name)).toEqual(["Gita Gramtest", "Kiran Guesttest", "Sam Speakertest", "Tara Tmodtest"]);
    await as(s, GRAM).grammarWordSave(130, { word: "  Immerse ", meaning: "To involve   deeply", example: null });
    expect((await as(s, GRAM).grammarSheet(130)).word).toEqual({ word: "Immerse", meaning: "To involve deeply", example: null, fromBooking: false });
    expect(await reason(as(s, GRAM).grammarWordSave(130, { word: " ", meaning: null, example: null }))).toBe("invalid_input:word_of_day");
    expect(await reason(as(s, GRAM).grammarWordSave(130, { word: "w".repeat(51), meaning: null, example: null }))).toBe("invalid_input:word_of_day");
    expect(s.state.audit_log.filter((a) => a.table_name === "grammarian_words")).toHaveLength(1);
  });

  it("a tap adds or takes one; notes save on their own; neither undoes the other", async () => {
    const s = world();
    const g = as(s, GRAM);
    const t = as(s, TMOD);
    const key = (await g.grammarSheet(130)).rows.find((r) => r.name === "Sam Speakertest")!.rowKey;
    expect(await g.grammarBump(130, key, 1)).toBe(1);
    const id = await g.grammarSave(130, key, { goodUse: "Vivid opening\r\nGood pause", toImprove: null });
    // The TMOD's phone still shows the old row: its tap adds one, the notes stay.
    expect(await t.grammarBump(130, key, 1)).toBe(2);
    expect(await g.grammarSave(130, key, { goodUse: "Vivid opening\nGood pause", toImprove: 'Fewer "basically"' })).toBe(id);
    const row = (await g.grammarSheet(130)).rows.find((r) => r.name === "Sam Speakertest")!;
    expect(row).toMatchObject({ entryId: id, wordUses: 2, goodUse: "Vivid opening\nGood pause", toImprove: 'Fewer "basically"', added: false });
    expect(s.state.grammarian_entries.find((e) => e.id === id)?.person_id).toBe(pid(3));
    expect(await g.grammarBump(130, key, -1)).toBe(1);
    expect(await g.grammarBump(130, key, -1)).toBe(0);
    expect(await g.grammarBump(130, key, -1)).toBe(0);
    expect(await reason(g.grammarBump(130, key, 2 as 1))).toBe("invalid_input:delta");
    expect(await reason(g.grammarSave(130, key, { goodUse: "g".repeat(301), toImprove: null }))).toBe("invalid_input:good_use");
    expect(await reason(g.grammarBump(130, `slot:${slot(9)}`, 1))).toBe("invalid_input:row_key");
    expect(await reason(g.grammarRemove(id))).toBe("not_added_row");
  });

  it("adds and removes a speaker by hand", async () => {
    const s = world();
    const g = as(s, GRAM);
    const id = await g.grammarAdd(130, "  Walk-in   Speaker ");
    await g.grammarBump(130, `entry:${id}`, 1);
    expect((await g.grammarSheet(130)).rows.at(-1)).toMatchObject({ name: "Walk-in Speaker", added: true, wordUses: 1 });
    await g.grammarRemove(id);
    expect((await g.grammarSheet(130)).rows.some((r) => r.name === "Walk-in Speaker")).toBe(false);
  });

  it("a meeting more than 7 days ago reads but takes no writes, except from an admin", async () => {
    const s = world();
    expect((await as(s, GRAM).grammarSheet(120)).word).toBeNull();
    expect(await reason(as(s, GRAM).grammarWordSave(120, { word: "Late", meaning: null, example: null }))).toBe("sheet_closed");
    await as(s, ADMIN).grammarWordSave(120, { word: "Resilient", meaning: null, example: null });
    expect((await as(s, GRAM).grammarSheet(120)).word?.word).toBe("Resilient");
  });
});

describe("FakeDaySession: own notes and tool links", () => {
  it("a member reads only their own notes, with the word", async () => {
    const s = world();
    const g = as(s, GRAM);
    const key = (await g.grammarSheet(130)).rows.find((r) => r.name === "Sam Speakertest")!.rowKey;
    await g.grammarBump(130, key, 1);
    await g.grammarBump(130, key, 1);
    await g.grammarSave(130, key, { goodUse: "Vivid opening", toImprove: null });
    const other = (await g.grammarSheet(130)).rows.find((r) => r.name === "Tara Tmodtest")!.rowKey;
    await g.grammarSave(130, other, { goodUse: null, toImprove: null });
    expect(await as(s, SPEAKER).myGrammarNotes()).toEqual([
      { meetingNumber: 130, title: "Meeting #130", startsAt: "2026-12-13T04:30:00.000Z", word: "Immerse", wordUses: 2, goodUse: "Vivid opening", toImprove: null },
    ]);
    expect(await as(s, TMOD).myGrammarNotes()).toEqual([]);
    expect(await as(s, OTHER).myGrammarNotes()).toEqual([]);
  });

  it("My profile links the Grammarian's screen within 7 days", async () => {
    const s = world();
    expect(await as(s, GRAM).myTools()).toEqual([{ meetingNumber: 130, startsAt: "2026-12-13T04:30:00.000Z", tool: "grammarian" }]);
  });
});

describe("SupabaseDaySession: the Grammarian's doors", () => {
  type Rpc = (fn: string, args?: Record<string, unknown>) => Promise<{ data: unknown; error: unknown }>;
  const client = (rpc: Rpc) => ({ rpc: vi.fn(rpc) });

  it("calls each door by name with its parameter names and maps the answers", async () => {
    const c = client(async (fn) => {
      if (fn === "member_grammarian_sheet") {
        return {
          data: {
            meeting_number: 130, title: "Meeting #130", starts_at: "2026-12-13T04:30:00+00:00", india_date: "2026-12-13",
            word: { word: "Immerse", meaning: null, example: "An example.", from_booking: false },
            rows: [{ row_key: "entry:x", entry_id: "x", name: "Sam", word_uses: 2, good_use: "Good", to_improve: null, added: true }],
          },
          error: null,
        };
      }
      if (fn === "member_my_grammar_notes") {
        return { data: [{ meeting_number: 130, title: "Meeting #130", starts_at: "2026-12-13T04:30:00+00:00", word: "Immerse", word_uses: 2, good_use: null, to_improve: "Pace" }], error: null };
      }
      if (fn === "member_grammarian_bump") return { data: 3, error: null };
      return { data: fn === "member_grammarian_word_save" || fn === "member_grammarian_remove" ? null : "id-1", error: null };
    });
    const d = new SupabaseDaySession(c);
    expect(await d.grammarSheet(130)).toEqual({
      meetingNumber: 130, title: "Meeting #130", startsAt: "2026-12-13T04:30:00.000Z", indiaDate: "2026-12-13",
      word: { word: "Immerse", meaning: null, example: "An example.", fromBooking: false },
      rows: [{ rowKey: "entry:x", entryId: "x", name: "Sam", wordUses: 2, goodUse: "Good", toImprove: null, added: true }],
    });
    await d.grammarWordSave(130, { word: "Immerse", meaning: "M", example: null });
    expect(await d.grammarBump(130, "slot:y", -1)).toBe(3);
    expect(await d.grammarSave(130, "slot:y", { goodUse: null, toImprove: "T" })).toBe("id-1");
    expect(await d.grammarAdd(130, "Walk In")).toBe("id-1");
    await d.grammarRemove("x");
    expect(await d.myGrammarNotes()).toEqual([{ meetingNumber: 130, title: "Meeting #130", startsAt: "2026-12-13T04:30:00.000Z", word: "Immerse", wordUses: 2, goodUse: null, toImprove: "Pace" }]);
    expect(c.rpc.mock.calls.map((x) => x)).toEqual([
      ["member_grammarian_sheet", { p_meeting_number: 130 }],
      ["member_grammarian_word_save", { p_meeting_number: 130, p_word: "Immerse", p_meaning: "M", p_example: null }],
      ["member_grammarian_bump", { p_meeting_number: 130, p_row_key: "slot:y", p_delta: -1 }],
      ["member_grammarian_save", { p_meeting_number: 130, p_row_key: "slot:y", p_good_use: null, p_to_improve: "T" }],
      ["member_grammarian_add", { p_meeting_number: 130, p_name: "Walk In" }],
      ["member_grammarian_remove", { p_entry_id: "x" }],
      ["member_my_grammar_notes", undefined],
    ]);
  });

  it("a sheet with no word maps to null", async () => {
    const c = client(async () => ({ data: { meeting_number: 1, title: "M", starts_at: "2026-12-13T04:30:00Z", india_date: "2026-12-13", word: null, rows: null }, error: null }));
    expect(await new SupabaseDaySession(c).grammarSheet(1)).toMatchObject({ word: null, rows: [] });
  });
});
