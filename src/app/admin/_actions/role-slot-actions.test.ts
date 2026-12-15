import { beforeEach, describe, expect, it, vi } from "vitest";
import { IDLE } from "@/lib/admin/action-state";
import type { AdminContext } from "@/lib/admin/auth";
import { FakeAdminData } from "@/lib/admin/fake-data";
import { FAKE_ADMIN } from "@/lib/admin/fake-users";
import { FakeFormsBackend, FakeStore } from "@/lib/forms/backend/fake";

/**
 * The admin role slot action on a meeting's screen: set up from the template,
 * add, rename, remove, assign a person or a guest, clear, and switch website
 * booking on and off. Invented names only.
 */

const ctx = vi.hoisted(() => ({ current: { state: "signed_out" } as AdminContext }));
vi.mock("@/lib/admin/auth", () => ({ getAdminContextForAction: async () => ctx.current }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn(), updateTag: vi.fn() }));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));

import { roleSlotAction } from "./role-slots";

const M = "33333333-0000-4000-8000-000000000106";
const P1 = "11111111-0000-4000-8000-000000000001";
const NOW = new Date("2026-12-20T05:30:00.000Z");

let data: FakeAdminData;
let doors: FakeFormsBackend;

beforeEach(() => {
  const store = new FakeStore(null, {
    admin_users: [{ user_id: FAKE_ADMIN.id, added_by: null, created_at: "2026-12-01T00:00:00.000Z" }],
    meetings: [
      { id: M, number: 106, title: "Meeting #106", theme: null, starts_at: "2027-01-03T10:30:00.000Z", ends_at: "2027-01-03T12:30:00.000Z", status: "published", kind: "regular", venue_override: null, agenda: [] },
    ],
    people: [
      { id: P1, full_name: "Slot Testperson", bio: null, photo_path: null, phone: null, email: null, consent_profile: true, consent_photo: false, consent_phone: false, consent_email: false },
    ],
  });
  data = new FakeAdminData(store, FAKE_ADMIN.id, () => NOW);
  doors = new FakeFormsBackend({ store, gateSecret: "x", now: () => NOW });
  ctx.current = { state: "admin", user: { id: FAKE_ADMIN.id, email: FAKE_ADMIN.email }, data };
});

const act = (values: Record<string, string>) => {
  const fd = new FormData();
  fd.set("meeting_id", M);
  for (const [k, v] of Object.entries(values)) fd.set(k, v);
  return roleSlotAction(IDLE, fd);
};
const slotId = async (name: string) => (await data.roleSlots(M)).slots.find((s) => s.roleName === name)!.id;

describe("roleSlotAction", () => {
  it("sets up the template, switches website booking on, assigns and clears", async () => {
    expect(await act({ intent: "setup" })).toMatchObject({ status: "ok", message: "38 roles added from the template." });
    expect(await act({ intent: "booking_on" })).toMatchObject({ status: "ok" });
    expect((await doors.publicMeetingSlots(106)).length).toBe(38);
    const ps3 = await slotId("Prepared Speaker 3");
    expect(await act({ intent: "assign", slot_id: ps3, holder: `person:${P1}` })).toMatchObject({ status: "ok" });
    expect((await doors.publicMeetingSlots(106)).find((s) => s.slot_id === ps3)?.display_name).toBe("Slot Testperson");
    const timer = await slotId("Timer");
    expect(await act({ intent: "assign", slot_id: timer, holder: "guest", guest_name: "Visitor Example" })).toMatchObject({ status: "ok" });
    expect((await doors.publicMeetingSlots(106)).find((s) => s.slot_id === timer)?.display_name).toBe("Guest");
    expect(await act({ intent: "booking_off" })).toMatchObject({
      status: "error",
      message: "Roles are booked on the website for this meeting. Clear those bookings first, then switch back to T360.",
    });
    await act({ intent: "clear", slot_id: ps3 });
    await act({ intent: "clear", slot_id: timer });
    expect(await act({ intent: "booking_off" })).toMatchObject({ status: "ok" });
  });

  it("adds, renames and removes; refuses a blank guest name, a taken name and removing a booked role", async () => {
    await act({ intent: "add", name: "Timer" });
    await act({ intent: "add", name: "Grammarian" });
    const gram = await slotId("Grammarian");
    expect(await act({ intent: "rename", slot_id: gram, name: "timer" })).toMatchObject({ status: "error", message: "This meeting already has a role with that name." });
    expect(await act({ intent: "rename", slot_id: gram, name: "Word Master" })).toMatchObject({ status: "ok" });
    expect(await act({ intent: "assign", slot_id: gram, holder: "guest", guest_name: "  " })).toMatchObject({ status: "error", fieldErrors: { guest_name: "Type the guest's name." } });
    await act({ intent: "assign", slot_id: gram, holder: `person:${P1}` });
    expect(await act({ intent: "remove", slot_id: gram })).toMatchObject({ status: "error", message: "Only an open role can be removed. Clear it first." });
    expect(await act({ intent: "remove", slot_id: await slotId("Timer") })).toMatchObject({ status: "ok" });
    expect((await data.roleSlots(M)).slots.map((s) => s.roleName)).toEqual(["Word Master"]);
  });

  it("refuses anyone who is not an admin", async () => {
    ctx.current = { state: "signed_out" };
    expect(await act({ intent: "setup" })).toMatchObject({ status: "error" });
  });
});
