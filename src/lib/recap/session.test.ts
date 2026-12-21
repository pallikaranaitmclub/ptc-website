import { describe, expect, it, vi } from "vitest";
import { isRoomError } from "@/lib/feedback/types";
import { FakeStore } from "@/lib/forms/backend/fake";
import { FakeDaySession } from "@/lib/meeting-day/fake";
import { SupabaseDaySession } from "@/lib/meeting-day/supabase";

/** The recap and history doors are called by name with the parameter names of 20261224090000_recap_history.sql. */
describe("SupabaseDaySession recap and history", () => {
  it("calls the doors and reads their jsonb", async () => {
    const rpc = vi.fn(async (fn: string) => {
      if (fn === "member_meeting_recap") return { data: { number: 106, title: "Meeting #106", starts_at: "2026-12-20T10:30:00Z", roles: [], winners: [], attendance: { members: 3, guests: 1 } }, error: null };
      if (fn === "member_my_history") return { data: null, error: null };
      return { data: { roles: [], attendance: [], wins: [], awards: [{ title: "Best Speaker", category: "meeting_award", awarded_on: "2026-12-20", meeting_number: 106 }] }, error: null };
    });
    const s = new SupabaseDaySession({ rpc });
    expect((await s.meetingRecap(106)).attendance).toEqual({ members: 3, guests: 1 });
    expect(rpc).toHaveBeenCalledWith("member_meeting_recap", { p_number: 106 });
    expect(await s.myHistory()).toBeNull();
    expect(rpc).toHaveBeenCalledWith("member_my_history", undefined);
    expect((await s.memberHistory("p1")).awards).toHaveLength(1);
    expect(rpc).toHaveBeenCalledWith("admin_member_history", { p_person_id: "p1" });
  });
  it("a refusal is a room error", async () => {
    const s = new SupabaseDaySession({ rpc: async () => ({ data: null, error: { code: "PT403", message: "not_room_host" } }) });
    const e = await s.meetingRecap(106).catch((x) => x);
    expect(isRoomError(e) && e.reason).toBe("not_room_host");
  });
});

describe("FakeDaySession recap and history", () => {
  const store = () =>
    new FakeStore(null, {
      people: [{ id: "p1", full_name: "Asha Test", bio: null, photo_path: null, phone: null, email: null, consent_profile: true, consent_photo: false, consent_phone: false, consent_email: false, auth_user_id: "u1" }],
      meetings: [{ id: "m1", number: 106, title: "Meeting #106", theme: null, starts_at: "2026-12-20T10:30:00Z", ends_at: "2026-12-20T12:30:00Z", status: "published", kind: "regular", venue_override: null, agenda: [], role_booking: "site" }],
      admin_users: [],
    });
  it("only the TMOD or an admin reads the full recap; anyone linked reads their own history", async () => {
    const s = new FakeDaySession(store(), "u1", () => new Date("2026-12-21T00:00:00Z"));
    expect(isRoomError(await s.meetingRecap(106).catch((x) => x))).toBe(true);
    expect(await s.myHistory()).toEqual({ roles: [], attendance: [], wins: [], awards: [] });
    expect(await new FakeDaySession(store(), "u-none", () => new Date()).myHistory()).toBeNull();
    expect(isRoomError(await s.memberHistory("p1").catch((x) => x))).toBe(true);
  });
});
