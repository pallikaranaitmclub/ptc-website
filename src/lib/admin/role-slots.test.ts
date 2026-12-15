import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";
import { FakeFormsBackend, FakeStore } from "@/lib/forms/backend/fake";
import { ROLE_TEMPLATE } from "@/lib/roles/site-booking";
import { FakeAdminData } from "./fake-data";
import { FAKE_ADMIN, FAKE_MEMBER } from "./fake-users";
import { SupabaseAdminData, toAdminError } from "./supabase-data";
import { isAdminError } from "./types";

/**
 * Admin role slots for website booking (20261216090000_site_role_booking.sql):
 * set up from the template, add, rename, remove an open slot, assign a person
 * or a guest, clear, and switch the meeting to website booking and back.
 * Invented names only.
 */

const NOW = new Date("2026-12-20T05:30:00.000Z");
const M = "33333333-0000-4000-8000-000000000106";
const P1 = "11111111-0000-4000-8000-000000000001";

function setup() {
  const store = new FakeStore(null, {
    admin_users: [{ user_id: FAKE_ADMIN.id, added_by: null, created_at: "2026-12-01T00:00:00.000Z" }],
    meetings: [
      { id: M, number: 106, title: "Meeting #106", theme: null, starts_at: "2027-01-03T10:30:00.000Z", ends_at: "2027-01-03T12:30:00.000Z", status: "published", kind: "regular", venue_override: null, agenda: [] },
    ],
    people: [
      { id: P1, full_name: "Slot Testperson", bio: null, photo_path: null, phone: null, email: null, consent_profile: false, consent_photo: false, consent_phone: false, consent_email: false },
    ],
  });
  let n = 0;
  const admin = new FakeAdminData(store, FAKE_ADMIN.id, () => NOW, () => `44444444-0000-4000-8000-${String(++n).padStart(12, "0")}`);
  const member = new FakeAdminData(store, FAKE_MEMBER.id, () => NOW);
  const doors = new FakeFormsBackend({ store, gateSecret: "x", now: () => NOW });
  return { store, admin, member, doors };
}

async function refusal(p: Promise<unknown>) {
  try {
    await p;
  } catch (e) {
    return isAdminError(e) ? `${e.code}${e.detail ? `:${e.detail}` : ""}` : "other";
  }
  return "none";
}

describe("admin role slots on the fake", () => {
  it("sets up the 38 template slots once, in template order, and audits each", async () => {
    const { admin, store } = setup();
    expect((await admin.roleSlots(M)).roleBooking).toBe("t360");
    await admin.addRoleSlots(M, [...ROLE_TEMPLATE]);
    await admin.addRoleSlots(M, [...ROLE_TEMPLATE]);
    const { slots } = await admin.roleSlots(M);
    expect(slots.map((s) => s.roleName)).toEqual([...ROLE_TEMPLATE]);
    expect(store.state.audit_log.filter((a) => a.table_name === "meeting_role_slots" && a.action === "insert")).toHaveLength(38);
  });

  it("adds, renames and removes slots; a name used twice is refused; a booked slot is not removed", async () => {
    const { admin } = setup();
    await admin.addRoleSlots(M, ["Timer", "Grammarian"]);
    const [timer, gram] = (await admin.roleSlots(M)).slots;
    expect(await refusal(admin.renameRoleSlot(gram.id, "  timer "))).toBe("duplicate:role_name");
    await admin.renameRoleSlot(gram.id, "Word Master");
    await admin.assignRoleSlot(timer.id, { personId: P1 });
    expect(await refusal(admin.removeRoleSlot(timer.id))).toBe("invalid:slot_booked");
    await admin.removeRoleSlot(gram.id);
    expect((await admin.roleSlots(M)).slots.map((s) => [s.roleName, s.personName])).toEqual([["Timer", "Slot Testperson"]]);
  });

  it("assigns a person or a guest, clears, and the public door masks them (scenario 5)", async () => {
    const { admin, doors } = setup();
    await admin.addRoleSlots(M, ["Timer", "Grammarian"]);
    await admin.setRoleBooking(M, "site");
    const [timer, gram] = (await admin.roleSlots(M)).slots;
    await admin.assignRoleSlot(timer.id, { personId: P1 });
    await admin.assignRoleSlot(gram.id, { guestName: "  Visitor   Example " });
    expect((await admin.roleSlots(M)).slots.map((s) => s.guestName)).toEqual([null, "Visitor Example"]);
    expect((await doors.publicMeetingSlots(106)).map((s) => [s.role_name, s.status, s.display_name])).toEqual([
      ["Grammarian", "booked", "Guest"],
      ["Timer", "booked", null],
    ]);
    await admin.assignRoleSlot(timer.id, null);
    expect((await doors.publicMeetingSlots(106)).find((s) => s.role_name === "Timer")?.status).toBe("open");
    expect(await refusal(admin.assignRoleSlot(timer.id, { guestName: "Bad\u202ename" }))).toBe("invalid");
  });

  it("switches to website booking; back to T360 only without bookings", async () => {
    const { admin, doors } = setup();
    await admin.addRoleSlots(M, ["Timer"]);
    expect(await doors.publicMeetingSlots(106)).toEqual([]);
    await admin.setRoleBooking(M, "site");
    expect((await doors.publicMeetingSlots(106)).length).toBe(1);
    const [timer] = (await admin.roleSlots(M)).slots;
    await admin.assignRoleSlot(timer.id, { personId: P1 });
    expect(await refusal(admin.setRoleBooking(M, "t360"))).toBe("invalid:site_bookings_exist");
    await admin.assignRoleSlot(timer.id, null);
    await admin.setRoleBooking(M, "t360");
    expect((await admin.roleSlots(M)).roleBooking).toBe("t360");
  });

  it("a non-admin reads no slots and every write is refused", async () => {
    const { admin, member } = setup();
    await admin.addRoleSlots(M, ["Timer"]);
    expect((await member.roleSlots(M)).slots).toEqual([]);
    expect(await refusal(member.addRoleSlots(M, ["Grammarian"]))).toBe("not_allowed");
    expect(await refusal(member.setRoleBooking(M, "site"))).toBe("not_allowed");
  });
});

describe("admin role slot errors from the database", () => {
  it("maps the switch guard and the slot name index", () => {
    expect(toAdminError({ code: "PT409", message: "site_bookings_exist" })).toMatchObject({ code: "invalid", detail: "site_bookings_exist" });
    expect(toAdminError({ code: "23505", message: 'duplicate key value violates unique constraint "meeting_role_slots_name_key"' })).toMatchObject({
      code: "duplicate",
      detail: "role_name",
    });
  });

  it("removes only an open slot through the table", async () => {
    const calls: unknown[][] = [];
    const chain: Record<string, unknown> = {};
    for (const m of ["delete", "eq", "is", "select"]) {
      chain[m] = (...args: unknown[]) => {
        calls.push([m, ...args]);
        return m === "select" ? Promise.resolve({ data: [], error: null }) : chain;
      };
    }
    const db = { from: (t: string) => (calls.push(["from", t]), chain) };
    const data = new SupabaseAdminData(db as unknown as SupabaseClient, FAKE_ADMIN.id);
    expect(await refusal(data.removeRoleSlot("44444444-0000-4000-8000-000000000001"))).toBe("invalid:slot_booked");
    expect(calls).toEqual([
      ["from", "meeting_role_slots"],
      ["delete"],
      ["eq", "id", "44444444-0000-4000-8000-000000000001"],
      ["is", "person_id", null],
      ["is", "guest_name", null],
      ["select", "id"],
    ]);
  });
});

describe("admin slot list", () => {
  it("groups slots like the public board and says who holds each", async () => {
    const { adminSlotGroups, slotHolderText } = await import("./role-slots");
    const slot = (id: string, roleName: string, over: Partial<{ personId: string; personName: string; guestName: string }> = {}) => ({
      id,
      meetingId: M,
      roleName,
      personId: over.personId ?? null,
      personName: over.personName ?? null,
      guestName: over.guestName ?? null,
      details: { speechTitle: null, pathwaysPath: null, pathwaysLevel: null, project: null, minutesMin: null, minutesMax: null, word: null, idiom: null, quote: null, theme: null },
    });
    const groups = adminSlotGroups([slot("a", "Table Topics Speaker 1"), slot("b", "Timer", { guestName: "Visitor Example" }), slot("c", "Toastmaster of the Day", { personId: P1, personName: "Slot Testperson" })]);
    expect(groups.map((g) => [g.label, g.slots.map((s) => s.id)])).toEqual([
      ["Key roles", ["c"]],
      ["TAG and support", ["b"]],
      ["Other roles", ["a"]],
    ]);
    expect(groups.flatMap((g) => g.slots.map(slotHolderText))).toEqual(["Booked: Slot Testperson", 'Guest: Visitor Example (the website shows "Guest")', "Open"]);
  });
});
