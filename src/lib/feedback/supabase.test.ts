import { describe, expect, it, vi } from "vitest";
import { SupabaseRoomGate, SupabaseRoomSession } from "./supabase";
import { isRoomError } from "./types";

/** The real doors are called by name with the parameter names of 20261221090000_feedback_voting.sql. */

type Rpc = (fn: string, args?: Record<string, unknown>) => Promise<{ data: unknown; error: unknown }>;
const client = (rpc: Rpc) => ({ rpc: vi.fn(rpc) });

describe("SupabaseRoomGate", () => {
  it("reads a room and turns its jsonb into the app's shape; null stays null", async () => {
    const c = client(async () => ({
      data: {
        meeting_number: 106, title: "Meeting #106", starts_at: "2026-12-13T05:00:00+00:00", india_date: "2026-12-13", window_open: true,
        window_ends_on: "2026-12-20", check_in_open: true, voting_status: "open", members_only: false,
        candidates: [{ candidate_id: "c1", category: "best_speaker", name: "Speaker Test" }],
        slip_targets: [{ target_id: "s1", full_name: "Speaker Test" }],
      },
      error: null,
    }));
    const gate = new SupabaseRoomGate(c);
    expect(await gate.publicMeetingRoom("0123456789abcdef")).toEqual({
      meetingNumber: 106, title: "Meeting #106", startsAt: "2026-12-13T05:00:00.000Z", indiaDate: "2026-12-13", windowOpen: true, windowEndsOn: "2026-12-20", checkInOpen: true,
      votingStatus: "open", membersOnly: false, candidates: [{ candidateId: "c1", category: "best_speaker", name: "Speaker Test" }], slipTargets: [{ targetId: "s1", fullName: "Speaker Test" }],
    });
    expect(c.rpc).toHaveBeenCalledWith("public_meeting_room", { p_code: "0123456789abcdef" });
    const empty = new SupabaseRoomGate(client(async () => ({ data: null, error: null })));
    expect(await empty.publicMeetingRoom("0123456789abcdef")).toBeNull();
  });

  it("sends the gate secret, ip hash and token by their SQL names, and maps refusals", async () => {
    const c = client(async () => ({ data: null, error: { code: "PT403", message: "members_only" } }));
    const gate = new SupabaseRoomGate(c);
    const err = await gate.roomCastVote({ gateSecret: "g", ipHash: "h", code: "x", ballotToken: "t", category: "best_speaker", candidateId: "c" }).catch((e) => e);
    expect(isRoomError(err) && err.reason).toBe("members_only");
    expect(c.rpc).toHaveBeenCalledWith("room_cast_vote", { p_gate_secret: "g", p_ip_hash: "h", p_room_code: "x", p_ballot_token: "t", p_category: "best_speaker", p_candidate_id: "c" });
  });

  it("rates and writes slips with every parameter", async () => {
    const c = client(async () => ({ data: "id-1", error: null }));
    const gate = new SupabaseRoomGate(c);
    await gate.roomRateMeeting({ gateSecret: "g", ipHash: "h", code: "x", ballotToken: "t", stars: 4, enjoyed: "a", improve: null, comeAgain: "maybe", name: null });
    expect(c.rpc).toHaveBeenLastCalledWith("room_rate_meeting", { p_gate_secret: "g", p_ip_hash: "h", p_room_code: "x", p_ballot_token: "t", p_stars: 4, p_enjoyed: "a", p_improve: null, p_come_again: "maybe", p_name: null });
    await gate.roomSubmitSlip({ gateSecret: "g", ipHash: "h", code: "x", targetId: "s", wentWell: "w", tryNext: null, writerName: "n" });
    expect(c.rpc).toHaveBeenLastCalledWith("room_submit_slip", { p_gate_secret: "g", p_ip_hash: "h", p_room_code: "x", p_target_id: "s", p_went_well: "w", p_try_next: null, p_writer_name: "n" });
  });
});

describe("SupabaseRoomSession", () => {
  it("results come back as numbers, and host refusals as reasons", async () => {
    const c = client(async (fn) =>
      fn === "member_vote_results"
        ? { data: [{ category: "best_speaker", candidate_id: "c1", name: "A Test", person_id: null, votes: "3", not_in_time: true }], error: null }
        : { data: null, error: { code: "PT403", message: "not_room_host" } },
    );
    const s = new SupabaseRoomSession(c);
    expect(await s.voteResults(106)).toEqual([{ category: "best_speaker", candidateId: "c1", name: "A Test", personId: null, votes: 3, notInTime: true }]);
    const err = await s.memberMeetingRoom(106).catch((e) => e);
    expect(isRoomError(err) && err.reason).toBe("not_room_host");
    expect(c.rpc).toHaveBeenLastCalledWith("member_meeting_room", { p_meeting_number: 106 });
  });

  it("a linked member is one with a profile row", async () => {
    expect(await new SupabaseRoomSession(client(async () => ({ data: [{ id: "p" }], error: null }))).isLinkedMember()).toBe(true);
    expect(await new SupabaseRoomSession(client(async () => ({ data: [], error: null }))).isLinkedMember()).toBe(false);
  });

  it("saves and clears a winner", async () => {
    const c = client(async () => ({ data: null, error: null }));
    const s = new SupabaseRoomSession(c);
    await s.saveWinner(106, "best_speaker", null);
    expect(c.rpc).toHaveBeenLastCalledWith("member_save_winner", { p_meeting_number: 106, p_category: "best_speaker", p_candidate_id: null });
  });
});
