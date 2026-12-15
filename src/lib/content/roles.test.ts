import { beforeEach, describe, expect, it, vi } from "vitest";
import { FakeFormsBackend, FakeStore } from "@/lib/forms/backend/fake";
import { ROLE_BOARD_SEED } from "@/lib/forms/backend/fake-roles";
import { fakeSeed } from "@/lib/forms/backend/fake-seed";
import type { MeetingRoleDoorRow } from "@/lib/forms/backend/types";
import type { PublicReader } from "@/lib/forms/reader";

/** The role board's getter: the read door's rows, cleaned, or none at all whenever anything is wrong. */

const reader = vi.hoisted(() => ({ current: null as PublicReader | null }));
vi.mock("@/lib/forms/reader", () => ({ publicReader: () => reader.current }));

import { getMeetingRoles, getMeetingSlots, meetingRolesFromDoor, meetingSlotsFromDoor } from "./roles";

const row = (over: Partial<MeetingRoleDoorRow> = {}): MeetingRoleDoorRow => ({
  role_name: "Timer",
  classification: "Tag roles",
  status: "open",
  display_name: null,
  agenda_url: ROLE_BOARD_SEED.agendaUrl,
  last_synced_at: "2026-12-02T02:30:00.123456+00:00",
  ...over,
});

/** A reader whose role door answers with `rows` (or throws). */
function stubReader(rows: unknown): PublicReader {
  return {
    publicMeetingRoles: vi.fn(async () => {
      if (rows instanceof Error) throw rows;
      return rows as MeetingRoleDoorRow[];
    }),
  } as unknown as PublicReader;
}

describe("meetingRolesFromDoor", () => {
  it("keeps good rows and gives the sync time as ISO UTC", () => {
    expect(meetingRolesFromDoor([row()])).toEqual([{ ...row(), last_synced_at: "2026-12-02T02:30:00.123Z" }]);
  });

  it("drops rows that are not role rows: no name, an unknown status, not an object", () => {
    const rows = [row({ role_name: "" }), row({ status: "pending" as never }), row({ role_name: 7 as never }), null, "Timer", row({ role_name: "Grammarian" })];
    expect(meetingRolesFromDoor(rows).map((r) => r.role_name)).toEqual(["Grammarian"]);
  });

  it("never keeps a name on an open role, and a name that is not text is no name", () => {
    expect(meetingRolesFromDoor([row({ display_name: "Kavin Example" })])[0].display_name).toBeNull();
    expect(meetingRolesFromDoor([row({ status: "booked", display_name: 5 as never })])[0].display_name).toBeNull();
    expect(meetingRolesFromDoor([row({ status: "booked", display_name: "Kavin Example" })])[0].display_name).toBe("Kavin Example");
  });

  it("an unreadable sync time or link is null, not an error", () => {
    const [r] = meetingRolesFromDoor([row({ last_synced_at: "yesterday", agenda_url: 3 as never, classification: {} as never })]);
    expect(r).toMatchObject({ last_synced_at: null, agenda_url: null, classification: null });
  });

  it("an answer that is not a list is no rows", () => {
    expect(meetingRolesFromDoor(null as never)).toEqual([]);
    expect(meetingRolesFromDoor({} as never)).toEqual([]);
  });
});

describe("getMeetingRoles", () => {
  beforeEach(() => {
    reader.current = null;
  });

  it("reads public_meeting_roles for that meeting number", async () => {
    reader.current = new FakeFormsBackend({ store: new FakeStore(null, fakeSeed(undefined)), gateSecret: "x" });
    const rows = await getMeetingRoles(ROLE_BOARD_SEED.meetingNumber);
    expect(rows.length).toBe(12);
    expect(rows.find((r) => r.role_name === "Toastmaster of the Day")?.display_name).toBe(ROLE_BOARD_SEED.shown.name);
    expect(await getMeetingRoles(100)).toEqual([]);
  });

  it("passes the number to the door", async () => {
    const stub = stubReader([row()]);
    reader.current = stub;
    await getMeetingRoles(105);
    expect(stub.publicMeetingRoles).toHaveBeenCalledWith(105);
  });

  it("is empty with no backend", async () => {
    expect(await getMeetingRoles(104)).toEqual([]);
  });

  it("is empty when the read fails (for example before the migration is applied)", async () => {
    reader.current = stubReader(new Error("function public.public_meeting_roles does not exist"));
    expect(await getMeetingRoles(104)).toEqual([]);
  });

  it("is empty when the door answers with nothing", async () => {
    reader.current = stubReader(null);
    expect(await getMeetingRoles(104)).toEqual([]);
  });
});

describe("meetingSlotsFromDoor and getMeetingSlots (website booking)", () => {
  const slot = { slot_id: "0f1e2d3c-4b5a-4968-8776-655443322110", role_name: "Timer", status: "booked", display_name: "Asha Example" };

  it("keeps good rows, drops malformed ones, and never a name on an open slot", () => {
    expect(
      meetingSlotsFromDoor([
        slot,
        { ...slot, slot_id: "not-a-uuid" },
        { ...slot, role_name: " " },
        { ...slot, status: "held" },
        { ...slot, status: "open", display_name: "Leak" },
        null,
      ]),
    ).toEqual([slot, { ...slot, status: "open", display_name: null }]);
  });

  it("reads public_meeting_slots for that number, and is empty when the read fails", async () => {
    const stub = { publicMeetingSlots: vi.fn(async () => [slot]) } as unknown as PublicReader;
    reader.current = stub;
    expect(await getMeetingSlots(106)).toEqual([slot]);
    expect(stub.publicMeetingSlots).toHaveBeenCalledWith(106);
    reader.current = { publicMeetingSlots: vi.fn(async () => Promise.reject(new Error("no such function"))) } as unknown as PublicReader;
    expect(await getMeetingSlots(106)).toEqual([]);
  });
});
