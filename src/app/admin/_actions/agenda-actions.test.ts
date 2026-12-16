import { revalidatePath, updateTag } from "next/cache";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { IDLE } from "@/lib/admin/action-state";
import type { AdminContext } from "@/lib/admin/auth";
import { FakeAdminData } from "@/lib/admin/fake-data";
import { FAKE_ADMIN } from "@/lib/admin/fake-users";
import { pagesFor } from "@/lib/admin/revalidate";
import { CONTENT_TAGS } from "@/lib/content/cache";
import { FakeFormsBackend, FakeStore } from "@/lib/forms/backend/fake";
import { effectiveSegments } from "@/lib/roles/agenda";

/**
 * The agenda editor's action on the meeting screen: saves the meeting's
 * agenda changes (or goes back to the template), audited, and refreshes
 * the public agenda page. Invented names only.
 */

const ctx = vi.hoisted(() => ({ current: { state: "signed_out" } as AdminContext }));
vi.mock("@/lib/admin/auth", () => ({ getAdminContextForAction: async () => ctx.current }));

import { agendaAction } from "./agenda";

const M = "a9e0da00-0000-4000-8000-000000000106";
const S = (n: number) => `a9e0da00-0000-4000-8000-0000000001${String(n).padStart(2, "0")}`;
const NOW = new Date("2026-12-02T05:30:00.000Z");

function setup() {
  const store = new FakeStore(null, {
    admin_users: [{ user_id: FAKE_ADMIN.id, added_by: null, created_at: "2026-12-01T00:00:00.000Z" }],
    meetings: [{ id: M, number: 106, title: "Meeting #106", theme: null, starts_at: "2027-03-07T10:15:00.000Z", ends_at: null, status: "published", kind: "regular", venue_override: null, agenda: [], role_booking: "site" }],
    meeting_role_slots: [
      { id: S(1), meeting_id: M, role_name: "Prepared Speaker 1", person_id: null, guest_name: "Speaker Guest Test" },
      { id: S(2), meeting_id: M, role_name: "Evaluator 1", person_id: null, guest_name: "Evaluator Guest Test" },
    ],
  });
  ctx.current = { state: "admin", user: { id: FAKE_ADMIN.id, email: FAKE_ADMIN.email }, data: new FakeAdminData(store, FAKE_ADMIN.id, () => NOW) };
  return { store, doors: new FakeFormsBackend({ store, gateSecret: "x", now: () => NOW }) };
}

const form = (values: Record<string, string>) => {
  const fd = new FormData();
  for (const [k, v] of Object.entries(values)) fd.append(k, v);
  return fd;
};
const tt25 = { segments: effectiveSegments(null).map((s) => (s.key === "table_topics" ? { ...s, minutes: 25 } : s)), pairings: [] };

describe("agendaAction", () => {
  beforeEach(() => {
    vi.mocked(updateTag).mockClear();
    vi.mocked(revalidatePath).mockClear();
  });

  it("saves the agenda, audits it, and the public agenda door has it at once (scenario 2)", async () => {
    const { store, doors } = setup();
    const result = await agendaAction(IDLE, form({ meeting_id: M, intent: "save", plan: JSON.stringify(tt25) }));
    expect(result).toMatchObject({ status: "ok", message: "Agenda saved. The website shows it now." });
    expect((await doors.publicMeetingAgenda(106))?.plan).toEqual(tt25);
    expect(store.state.audit_log.at(-1)).toMatchObject({ table_name: "meetings", row_id: M, changed_columns: ["agenda_plan"] });
    expect(updateTag).toHaveBeenCalledWith(CONTENT_TAGS.meetings);
    expect(revalidatePath).toHaveBeenCalledWith("/meetings/[number]/agenda", "page");
    expect(pagesFor(CONTENT_TAGS.people)).toContain("/meetings/[number]/agenda");
  });

  it("the template unchanged is stored as no changes; Reset to template clears them", async () => {
    const { store } = setup();
    await agendaAction(IDLE, form({ meeting_id: M, intent: "save", plan: JSON.stringify(tt25) }));
    expect(await agendaAction(IDLE, form({ meeting_id: M, intent: "reset" }))).toMatchObject({ status: "ok", message: "Back to the template agenda." });
    expect(store.state.meetings[0].agenda_plan).toBeNull();
    await agendaAction(IDLE, form({ meeting_id: M, intent: "save", plan: JSON.stringify({ segments: effectiveSegments(null), pairings: [] }) }));
    expect(store.state.meetings[0].agenda_plan).toBeNull();
  });

  it("saves a pairing and drops one whose slot the meeting no longer has", async () => {
    const { store } = setup();
    const pairings = [
      { speaker: S(1), evaluator: S(2) },
      { speaker: S(9), evaluator: S(8) },
    ];
    await agendaAction(IDLE, form({ meeting_id: M, intent: "save", plan: JSON.stringify({ segments: [], pairings }) }));
    expect(store.state.meetings[0].agenda_plan).toEqual({ segments: [], pairings: [pairings[0]] });
  });

  it("refuses a bad plan in plain words, a bad meeting id, and a non-admin", async () => {
    setup();
    const bad = await agendaAction(IDLE, form({ meeting_id: M, intent: "save", plan: JSON.stringify({ segments: [{ key: "timer_report", minutes: 0, hidden: false }], pairings: [] }) }));
    expect(bad).toMatchObject({ status: "error", message: "Each segment needs 1 to 120 minutes, and a custom one a title of up to 80 characters." });
    expect(await agendaAction(IDLE, form({ meeting_id: M, intent: "save", plan: "{not json" }))).toMatchObject({ status: "error" });
    expect(await agendaAction(IDLE, form({ meeting_id: "x", intent: "save", plan: "{}" }))).toMatchObject({ status: "error" });
    ctx.current = { state: "signed_out" } as AdminContext;
    expect(await agendaAction(IDLE, form({ meeting_id: M, intent: "reset" }))).toMatchObject({ status: "error" });
  });
});
