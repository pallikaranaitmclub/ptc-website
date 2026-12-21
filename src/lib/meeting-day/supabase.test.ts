import { describe, expect, it, vi } from "vitest";
import { isRoomError } from "@/lib/feedback/types";
import { SupabaseDayGate, SupabaseDaySession } from "./supabase";

/** The real doors are called by name with the parameter names of 20261222090000_meeting_day.sql. */

type Rpc = (fn: string, args?: Record<string, unknown>) => Promise<{ data: unknown; error: unknown }>;
const client = (rpc: Rpc) => ({ rpc: vi.fn(rpc) });

describe("SupabaseDayGate", () => {
  it("sends the guest check-in with every parameter and returns the outcome", async () => {
    const c = client(async () => ({ data: "came_again", error: null }));
    const out = await new SupabaseDayGate(c).roomGuestCheckIn({
      gateSecret: "g", ipHash: "h", code: "0123456789abcdef", fullName: "Ravi Test", phone: "+91 98765 00002", email: null, heardFrom: "WhatsApp", consent: true, emailOptIn: false,
    });
    expect(out).toBe("came_again");
    expect(c.rpc).toHaveBeenCalledWith("room_guest_check_in", {
      p_gate_secret: "g", p_ip_hash: "h", p_room_code: "0123456789abcdef", p_full_name: "Ravi Test", p_phone: "+91 98765 00002", p_email: null,
      p_heard_from: "WhatsApp", p_consent: true, p_email_opt_in: false,
    });
  });
  it("an unknown outcome or a refusal is an error", async () => {
    const odd = await new SupabaseDayGate(client(async () => ({ data: "maybe", error: null }))).roomGuestCheckIn({
      gateSecret: "g", ipHash: "h", code: "x", fullName: "X", phone: "9876500001", email: null, heardFrom: null, consent: true, emailOptIn: false,
    }).catch((e) => e);
    expect(isRoomError(odd) && odd.reason).toBe("unavailable");
    const closed = await new SupabaseDayGate(client(async () => ({ data: null, error: { code: "PT409", message: "check_in_closed" } }))).roomGuestCheckIn({
      gateSecret: "g", ipHash: "h", code: "x", fullName: "X", phone: "9876500001", email: null, heardFrom: null, consent: true, emailOptIn: false,
    }).catch((e) => e);
    expect(isRoomError(closed) && closed.reason).toBe("check_in_closed");
  });
});

describe("SupabaseDaySession", () => {
  it("check-in and attendance", async () => {
    const c = client(async (fn) => {
      if (fn === "member_check_in") return { data: { checked_in_at: "2026-12-13T04:32:00+00:00", already: false }, error: null };
      if (fn === "member_my_check_in") return { data: "2026-12-13T04:32:00+00:00", error: null };
      return {
        data: {
          meeting_number: 106, india_date: "2026-12-13", check_in_open: true, counts: { members: 1, guests: 1 },
          members_in: [{ person_id: "p1", full_name: "Asha Test", checked_in_at: "2026-12-13T04:32:00+00:00", how: "self" }],
          members_not_in: [{ person_id: "p2", full_name: "Bala Test" }],
          guests: [{ first_name: "Priya", checked_in_at: "2026-12-13T04:35:00+00:00" }],
        },
        error: null,
      };
    });
    const s = new SupabaseDaySession(c);
    expect(await s.memberCheckIn("code")).toEqual({ checkedInAt: "2026-12-13T04:32:00.000Z", already: false });
    expect(c.rpc).toHaveBeenCalledWith("member_check_in", { p_room_code: "code" });
    expect(await s.memberMyCheckIn("code")).toBe("2026-12-13T04:32:00.000Z");
    expect(await s.attendance(106)).toEqual({
      meetingNumber: 106, indiaDate: "2026-12-13", checkInOpen: true, counts: { members: 1, guests: 1 },
      membersIn: [{ personId: "p1", fullName: "Asha Test", checkedInAt: "2026-12-13T04:32:00.000Z", how: "self" }],
      membersNotIn: [{ personId: "p2", fullName: "Bala Test" }],
      guests: [{ firstName: "Priya", checkedInAt: "2026-12-13T04:35:00.000Z" }],
    });
    await s.markPresent(106, "p2");
    expect(c.rpc).toHaveBeenCalledWith("member_mark_present", { p_meeting_number: 106, p_person_id: "p2" });
    await s.unmarkPresent(106, "p2");
    expect(c.rpc).toHaveBeenCalledWith("member_unmark_present", { p_meeting_number: 106, p_person_id: "p2" });
  });

  it("timer sheet and writes", async () => {
    const c = client(async (fn) =>
      fn === "member_timer_sheet"
        ? {
            data: {
              meeting_number: 106, title: "Meeting #106", starts_at: "2026-12-13T04:30:00+00:00", india_date: "2026-12-13",
              rows: [{ row_key: "slot:s1", entry_id: null, name: "Asha Test", kind: "speech", green_seconds: 300, yellow_seconds: 360, red_seconds: 420, duration_seconds: 461, result: "over", added: false }],
            },
            error: null,
          }
        : { data: "e1", error: null },
    );
    const s = new SupabaseDaySession(c);
    expect(await s.timerSheet(106)).toEqual({
      meetingNumber: 106, title: "Meeting #106", startsAt: "2026-12-13T04:30:00.000Z", indiaDate: "2026-12-13",
      rows: [{ rowKey: "slot:s1", entryId: null, name: "Asha Test", kind: "speech", greenSeconds: 300, yellowSeconds: 360, redSeconds: 420, durationSeconds: 461, result: "over", added: false }],
    });
    expect(await s.timerSave(106, "slot:s1", { green: 300, yellow: 360, red: 420 }, 461)).toBe("e1");
    expect(c.rpc).toHaveBeenCalledWith("member_timer_save", { p_meeting_number: 106, p_row_key: "slot:s1", p_green: 300, p_yellow: 360, p_red: 420, p_duration: 461 });
    await s.timerAdd(106, "Late Test", "table_topics");
    expect(c.rpc).toHaveBeenCalledWith("member_timer_add", { p_meeting_number: 106, p_name: "Late Test", p_kind: "table_topics" });
    await s.timerRemove("e1");
    expect(c.rpc).toHaveBeenCalledWith("member_timer_remove", { p_entry_id: "e1" });
  });

  it("ah-counter sheet, taps, stats and tools", async () => {
    const counts = { ah: 3, um: 2, er: 0, so: 0, and: 0, like: 0, you_know: 0, repeat: 0, other: 0, total: 5 };
    const c = client(async (fn) => {
      switch (fn) {
        case "member_ah_sheet":
          return { data: { meeting_number: 106, title: "Meeting #106", starts_at: "2026-12-13T04:30:00+00:00", india_date: "2026-12-13", rows: [{ row_key: "slot:s1", entry_id: "e1", name: "Asha Test", counts, added: false }] }, error: null };
        case "member_ah_bump":
          return { data: counts, error: null };
        case "member_my_meeting_stats":
          return {
            data: [{ meeting_number: 106, title: "Meeting #106", starts_at: "2026-12-13T04:30:00+00:00", timings: [{ kind: "speech", duration_seconds: 372, green_seconds: 300, yellow_seconds: 360, red_seconds: 420, result: "within" }], fillers: counts }],
            error: null,
          };
        case "member_my_meeting_tools":
          return { data: [{ meeting_number: 106, starts_at: "2026-12-13T04:30:00+00:00", tool: "timer" }], error: null };
        default:
          return { data: "e2", error: null };
      }
    });
    const s = new SupabaseDaySession(c);
    expect((await s.ahSheet(106)).rows).toEqual([{ rowKey: "slot:s1", entryId: "e1", name: "Asha Test", counts, added: false }]);
    expect(await s.ahBump(106, "slot:s1", "you_know", -1)).toEqual(counts);
    expect(c.rpc).toHaveBeenCalledWith("member_ah_bump", { p_meeting_number: 106, p_row_key: "slot:s1", p_word: "you_know", p_delta: -1 });
    expect(await s.ahAdd(106, "Walkin Test")).toBe("e2");
    expect(c.rpc).toHaveBeenCalledWith("member_ah_add", { p_meeting_number: 106, p_name: "Walkin Test" });
    await s.ahRemove("e2");
    expect(c.rpc).toHaveBeenCalledWith("member_ah_remove", { p_entry_id: "e2" });
    expect(await s.myStats()).toEqual([
      { meetingNumber: 106, title: "Meeting #106", startsAt: "2026-12-13T04:30:00.000Z", timings: [{ kind: "speech", durationSeconds: 372, greenSeconds: 300, yellowSeconds: 360, redSeconds: 420, result: "within" }], fillers: counts },
    ]);
    expect(await s.myTools()).toEqual([{ meetingNumber: 106, startsAt: "2026-12-13T04:30:00.000Z", tool: "timer" }]);
  });

  it("maps refusals to reasons", async () => {
    const s = new SupabaseDaySession(client(async () => ({ data: null, error: { code: "PT403", message: "not_meeting_role" } })));
    const err = await s.timerSheet(106).catch((e) => e);
    expect(isRoomError(err) && err.reason).toBe("not_meeting_role");
  });
});
