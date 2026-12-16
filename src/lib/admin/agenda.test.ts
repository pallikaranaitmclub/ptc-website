import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";
import { FakeStore } from "@/lib/forms/backend/fake";
import { effectiveSegments, type AgendaPlan } from "@/lib/roles/agenda";
import { EMPTY_DETAILS } from "@/lib/roles/site-booking";
import { adminAgendaSlots, keepKnownPairings } from "./agenda";
import { FakeAdminData } from "./fake-data";
import { FAKE_ADMIN, FAKE_MEMBER } from "./fake-users";
import { SupabaseAdminData, toAdminError } from "./supabase-data";
import { isAdminError, type AdminRoleSlot } from "./types";

/**
 * Admin agenda changes (20261217090000_meeting_agenda.sql): read and save
 * meetings.agenda_plan, audited, admins only; names for the copy texts.
 * Invented names only.
 */

const NOW = new Date("2026-12-20T05:30:00.000Z");
const M = "33333333-0000-4000-8000-000000000106";
const OTHER = "33333333-0000-4000-8000-000000000107";
const S = (n: number) => `55555555-0000-4000-8000-${String(n).padStart(12, "0")}`;
const P1 = "11111111-0000-4000-8000-000000000001";
const P2 = "11111111-0000-4000-8000-000000000002";

function setup() {
  const meeting = (id: string, number: number) => ({ id, number, title: `Meeting #${number}`, theme: null, starts_at: "2027-01-03T10:30:00.000Z", ends_at: null, status: "published" as const, kind: "regular" as const, venue_override: null, agenda: [], role_booking: "site" as const });
  const store = new FakeStore(null, {
    admin_users: [{ user_id: FAKE_ADMIN.id, added_by: null, created_at: "2026-12-01T00:00:00.000Z" }],
    meetings: [meeting(M, 106), meeting(OTHER, 107)],
    meeting_role_slots: [
      { id: S(1), meeting_id: M, role_name: "Prepared Speaker 1", person_id: null, guest_name: null },
      { id: S(2), meeting_id: M, role_name: "Evaluator 1", person_id: null, guest_name: null },
      { id: S(3), meeting_id: M, role_name: "Timer", person_id: null, guest_name: null },
      { id: S(4), meeting_id: OTHER, role_name: "Evaluator 1", person_id: null, guest_name: null },
    ],
  });
  return { store, admin: new FakeAdminData(store, FAKE_ADMIN.id, () => NOW), member: new FakeAdminData(store, FAKE_MEMBER.id, () => NOW) };
}

async function refusal(p: Promise<unknown>) {
  try {
    await p;
  } catch (e) {
    return isAdminError(e) ? `${e.code}${e.detail ? `:${e.detail}` : ""}` : "other";
  }
  return "none";
}

const PLAN: AgendaPlan = {
  segments: effectiveSegments(null).map((s) => (s.key === "table_topics" ? { ...s, minutes: 25 } : s)),
  pairings: [{ speaker: S(1), evaluator: S(2) }],
};

describe("agenda plan on the fake", () => {
  it("starts on the template, saves a plan and a reset, each audited as one change of agenda_plan", async () => {
    const { admin, store } = setup();
    expect(await admin.getAgendaPlan(M)).toBeNull();
    await admin.saveAgendaPlan(M, PLAN);
    expect(await admin.getAgendaPlan(M)).toEqual(PLAN);
    await admin.saveAgendaPlan(M, null);
    expect(await admin.getAgendaPlan(M)).toBeNull();
    expect(store.state.audit_log.filter((a) => a.table_name === "meetings").map((a) => [a.row_id, a.changed_columns])).toEqual([
      [M, ["agenda_plan"]],
      [M, ["agenda_plan"]],
    ]);
  });

  it("editing the meeting's details keeps its agenda changes", async () => {
    const { admin } = setup();
    await admin.saveAgendaPlan(M, PLAN);
    const meeting = (await admin.getMeeting(M))!;
    await admin.saveMeeting(M, { ...meeting, title: "Meeting #106 renamed" });
    expect(await admin.getAgendaPlan(M)).toEqual(PLAN);
  });

  it("refuses a pairing with a slot of another meeting or of the wrong kind, a bad plan, an unknown meeting and a non-admin", async () => {
    const { admin, member } = setup();
    expect(await refusal(admin.saveAgendaPlan(M, { segments: [], pairings: [{ speaker: S(1), evaluator: S(4) }] }))).toBe("invalid:pairings");
    expect(await refusal(admin.saveAgendaPlan(M, { segments: [], pairings: [{ speaker: S(3), evaluator: S(2) }] }))).toBe("invalid:pairings");
    expect(await refusal(admin.saveAgendaPlan(M, { segments: [{ key: "timer_report", minutes: 0, hidden: false }], pairings: [] }))).toBe("invalid:segments");
    expect(await refusal(admin.saveAgendaPlan("33333333-0000-4000-8000-000000000999", PLAN))).toBe("not_found");
    expect(await refusal(member.saveAgendaPlan(M, PLAN))).toBe("not_allowed");
    expect(await admin.getAgendaPlan(M)).toBeNull();
  });
});

describe("agenda plan through PostgREST", () => {
  function recorder(result: { data: unknown; error: unknown }) {
    const calls: unknown[][] = [];
    const chain: Record<string, unknown> = {};
    for (const m of ["select", "update", "eq", "maybeSingle"]) {
      chain[m] = (...args: unknown[]) => {
        calls.push([m, ...args]);
        return (m === "select" && calls.some((c) => c[0] === "update")) || m === "maybeSingle" ? Promise.resolve(result) : chain;
      };
    }
    const db = { from: (t: string) => (calls.push(["from", t]), chain) };
    return { calls, data: new SupabaseAdminData(db as unknown as SupabaseClient, FAKE_ADMIN.id) };
  }

  it("saves the plan as one update of the meeting row", async () => {
    const { calls, data } = recorder({ data: [{ id: M }], error: null });
    await data.saveAgendaPlan(M, PLAN);
    expect(calls).toEqual([["from", "meetings"], ["update", { agenda_plan: PLAN }], ["eq", "id", M], ["select", "id"]]);
  });

  it("reads the plan of one meeting", async () => {
    const { calls, data } = recorder({ data: { agenda_plan: PLAN }, error: null });
    expect(await data.getAgendaPlan(M)).toEqual(PLAN);
    expect(calls).toEqual([["from", "meetings"], ["select", "agenda_plan"], ["eq", "id", M], ["maybeSingle"]]);
  });

  it("a refused plan is invalid with the part that is wrong", () => {
    expect(toAdminError({ code: "PT400", message: "invalid_input", details: "pairings" })).toMatchObject({ code: "invalid", detail: "pairings" });
  });
});

describe("names for the copy texts", () => {
  const slot = (id: string, roleName: string, over: Partial<AdminRoleSlot> = {}): AdminRoleSlot => ({
    id,
    meetingId: M,
    roleName,
    personId: null,
    personName: null,
    guestName: null,
    details: EMPTY_DETAILS,
    ...over,
  });
  const slots = [
    slot(S(1), "Prepared Speaker 1", { personId: P1, personName: "Asha Example" }),
    slot(S(2), "Evaluator 1", { personId: P2, personName: "Ravi Example" }),
    slot(S(3), "Timer", { guestName: "Visitor Example" }),
    slot(S(5), "Grammarian"),
  ];
  const people = [
    { id: P1, consentProfile: false },
    { id: P2, consentProfile: true },
  ];

  it("full: every booked person and guest by name (WhatsApp, admin only)", () => {
    expect(adminAgendaSlots(slots, people, "full").map((s) => [s.roleName, s.booked, s.name])).toEqual([
      ["Prepared Speaker 1", true, "Asha Example"],
      ["Evaluator 1", true, "Ravi Example"],
      ["Timer", true, "Visitor Example"],
      ["Grammarian", false, null],
    ]);
  });

  it("public: a name only with consent, Guest for a guest (LinkedIn, as the website shows)", () => {
    expect(adminAgendaSlots(slots, people, "public").map((s) => s.name)).toEqual([null, "Ravi Example", "Guest", null]);
  });

  it("keeps only pairings whose slots the meeting still has", () => {
    expect(keepKnownPairings({ segments: [], pairings: [{ speaker: S(1), evaluator: S(2) }, { speaker: S(1), evaluator: S(9) }] }, slots)).toEqual({
      segments: [],
      pairings: [{ speaker: S(1), evaluator: S(2) }],
    });
  });
});
