import { beforeEach, describe, expect, it, vi } from "vitest";
import { FakeFormsBackend, FakeStore } from "@/lib/forms/backend/fake";
import type { PublicReader } from "@/lib/forms/reader";

/** The agenda page's getter: the read door's answer, cleaned; null whenever it is not a website-booked meeting or anything is wrong. */

const reader = vi.hoisted(() => ({ current: null as PublicReader | null }));
vi.mock("@/lib/forms/reader", () => ({ publicReader: () => reader.current }));

import { getMeetingAgenda, meetingAgendaFromDoor } from "./agenda";

const ID = (n: number) => `0f1e2d3c-4b5a-4968-8776-${String(n).padStart(12, "0")}`;
const detail = { speech_title: null, pathways_path: null, pathways_level: null, project: null, minutes_min: null, minutes_max: null, word: null, idiom: null, quote: null, theme: null };
const door = {
  number: 106,
  title: "Meeting #106",
  theme: "Courage",
  starts_at: "2027-03-07T10:15:00+00:00",
  ends_at: "2027-03-07T12:15:00+00:00",
  plan: { segments: [{ key: "table_topics", minutes: 25, hidden: false }], pairings: [] },
  slots: [
    { slot_id: ID(1), role_name: "Prepared Speaker 1", status: "booked", display_name: "Asha Example", ...detail, speech_title: "The Long Road", pathways_level: 2 },
    { slot_id: ID(2), role_name: "Evaluator 1", status: "booked", display_name: null, ...detail },
    { slot_id: ID(3), role_name: "Timer", status: "open", display_name: "Leak", ...detail },
  ],
};

describe("meetingAgendaFromDoor", () => {
  it("gives the meeting, the plan and the slots with names only on booked slots", () => {
    const a = meetingAgendaFromDoor(door)!;
    expect(a).toMatchObject({ number: 106, title: "Meeting #106", theme: "Courage", startsAt: "2027-03-07T10:15:00.000Z", endsAt: "2027-03-07T12:15:00.000Z" });
    expect(a.plan).toEqual(door.plan);
    expect(a.slots.map((s) => [s.roleName, s.booked, s.name])).toEqual([
      ["Prepared Speaker 1", true, "Asha Example"],
      ["Evaluator 1", true, null],
      ["Timer", false, null],
    ]);
    expect(a.slots[0].details).toMatchObject({ speechTitle: "The Long Road", pathwaysLevel: 2, project: null });
  });

  it("a plan that does not check out is the template; malformed slots are left out", () => {
    const a = meetingAgendaFromDoor({ ...door, plan: { segments: [{ key: "karaoke" }], pairings: [] }, slots: [...door.slots, { slot_id: "x", role_name: "Bad" }, null] })!;
    expect(a.plan).toBeNull();
    expect(a.slots).toHaveLength(3);
  });

  it("no answer, or an answer that is not a meeting, is null", () => {
    expect(meetingAgendaFromDoor(null)).toBeNull();
    expect(meetingAgendaFromDoor({ ...door, starts_at: "soon" })).toBeNull();
    expect(meetingAgendaFromDoor({ ...door, number: "106" })).toBeNull();
    expect(meetingAgendaFromDoor([door])).toBeNull();
  });
});

describe("getMeetingAgenda", () => {
  beforeEach(() => {
    reader.current = null;
  });

  it("reads public_meeting_agenda for that number; null for another meeting, a failed read, or no backend", async () => {
    const store = new FakeStore(null, {
      meetings: [
        { id: ID(90), number: 106, title: "Meeting #106", theme: null, starts_at: door.starts_at, ends_at: null, status: "published", kind: "regular", venue_override: null, agenda: [], role_booking: "site" },
        { id: ID(91), number: 105, title: "Meeting #105", theme: null, starts_at: door.starts_at, ends_at: null, status: "published", kind: "regular", venue_override: null, agenda: [] },
      ],
      meeting_role_slots: [{ id: ID(1), meeting_id: ID(90), role_name: "Timer", person_id: null, guest_name: null }],
    });
    reader.current = new FakeFormsBackend({ store, gateSecret: "x" });
    expect((await getMeetingAgenda(106))?.slots.map((s) => s.roleName)).toEqual(["Timer"]);
    expect(await getMeetingAgenda(105)).toBeNull();
    reader.current = { publicMeetingAgenda: vi.fn(async () => Promise.reject(new Error("down"))) } as unknown as PublicReader;
    expect(await getMeetingAgenda(106)).toBeNull();
    reader.current = null;
    expect(await getMeetingAgenda(106)).toBeNull();
  });
});
