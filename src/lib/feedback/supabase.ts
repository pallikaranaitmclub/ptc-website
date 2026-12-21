import {
  toRoomError,
  type HostRoom,
  type MyFeedbackSlip,
  type MyRoom,
  type MyVote,
  type PublicRoom,
  type RatingInput,
  type RoomGateDoors,
  type RoomSessionDoors,
  type SlipInput,
  type VoteCategory,
  type VoteResult,
  type VotingStatus,
} from "./types";

/**
 * The real feedback and voting doors through supabase-js rpc(). The guest
 * doors run with the anon (publishable) key and the forms gate secret; the
 * member and host doors with the signed-in login's own session. The
 * service-role key is never used. https://supabase.com/docs/reference/javascript/rpc
 */

/** The one method these adapters use, so tests can pass a stand-in. */
export type RpcClient = { rpc(fn: string, args?: Record<string, unknown>): PromiseLike<{ data: unknown; error: unknown }> };

async function call<T>(db: RpcClient, fn: string, args?: Record<string, unknown>): Promise<T> {
  const { data, error } = await db.rpc(fn, args);
  if (error) throw toRoomError(error as { code?: string; message?: string; details?: string | null });
  return data as T;
}

const iso = (v: string) => new Date(v).toISOString();
const isoOrNull = (v: string | null) => (v ? iso(v) : null);

type RoomJson = {
  meeting_number: number;
  title: string;
  starts_at: string;
  india_date: string;
  window_open: boolean;
  window_ends_on: string;
  check_in_open?: boolean;
  voting_status: VotingStatus;
  members_only: boolean;
  candidates: { candidate_id: string; category: VoteCategory; name: string }[];
  slip_targets: { target_id: string; full_name: string }[];
};

type VoteRow = { category: VoteCategory; candidate_id: string };
const toVotes = (rows: VoteRow[] | null): MyVote[] => (rows ?? []).map((r) => ({ category: r.category, candidateId: r.candidate_id }));

export class SupabaseRoomGate implements RoomGateDoors {
  constructor(private readonly db: RpcClient) {}

  async publicMeetingRoom(code: string): Promise<PublicRoom | null> {
    const r = await call<RoomJson | null>(this.db, "public_meeting_room", { p_code: code });
    if (!r) return null;
    return {
      meetingNumber: r.meeting_number,
      title: r.title,
      startsAt: iso(r.starts_at),
      indiaDate: r.india_date,
      windowOpen: r.window_open,
      windowEndsOn: r.window_ends_on,
      checkInOpen: r.check_in_open === true,
      votingStatus: r.voting_status,
      membersOnly: r.members_only,
      candidates: (r.candidates ?? []).map((c) => ({ candidateId: c.candidate_id, category: c.category, name: c.name })),
      slipTargets: (r.slip_targets ?? []).map((s) => ({ targetId: s.target_id, fullName: s.full_name })),
    };
  }

  async roomCastVote(a: Parameters<RoomGateDoors["roomCastVote"]>[0]): Promise<void> {
    await call(this.db, "room_cast_vote", {
      p_gate_secret: a.gateSecret,
      p_ip_hash: a.ipHash,
      p_room_code: a.code,
      p_ballot_token: a.ballotToken,
      p_category: a.category,
      p_candidate_id: a.candidateId,
    });
  }

  async roomMyVotes(a: Parameters<RoomGateDoors["roomMyVotes"]>[0]): Promise<MyVote[]> {
    return toVotes(await call<VoteRow[] | null>(this.db, "room_my_votes", { p_gate_secret: a.gateSecret, p_room_code: a.code, p_ballot_token: a.ballotToken }));
  }

  roomSubmitSlip(a: Parameters<RoomGateDoors["roomSubmitSlip"]>[0]): Promise<string> {
    return call<string>(this.db, "room_submit_slip", {
      p_gate_secret: a.gateSecret,
      p_ip_hash: a.ipHash,
      p_room_code: a.code,
      p_target_id: a.targetId,
      p_went_well: a.wentWell,
      p_try_next: a.tryNext,
      p_writer_name: a.writerName,
    });
  }

  roomRateMeeting(a: Parameters<RoomGateDoors["roomRateMeeting"]>[0]): Promise<string> {
    return call<string>(this.db, "room_rate_meeting", {
      p_gate_secret: a.gateSecret,
      p_ip_hash: a.ipHash,
      p_room_code: a.code,
      p_ballot_token: a.ballotToken,
      p_stars: a.stars,
      p_enjoyed: a.enjoyed,
      p_improve: a.improve,
      p_come_again: a.comeAgain,
      p_name: a.name,
    });
  }
}

type HostJson = {
  meeting_id: string;
  meeting_number: number;
  title: string;
  status: string;
  starts_at: string;
  india_date: string;
  window_ends_on: string;
  room_code: string;
  voting_status: VotingStatus;
  voting_opened_at: string | null;
  voting_closed_at: string | null;
  auto_close_at: string;
  candidates: { candidate_id: string; category: VoteCategory; name: string; person_id: string | null }[];
  winners: { category: VoteCategory; candidate_name: string; person_id: string | null }[];
};

export class SupabaseRoomSession implements RoomSessionDoors {
  constructor(private readonly db: RpcClient) {}

  async isLinkedMember(): Promise<boolean> {
    const rows = await call<unknown[] | null>(this.db, "member_my_profile");
    return (rows ?? []).length > 0;
  }

  async memberCastVote(code: string, category: VoteCategory, candidateId: string): Promise<void> {
    await call(this.db, "member_cast_vote", { p_room_code: code, p_category: category, p_candidate_id: candidateId });
  }

  async memberMyVotes(code: string): Promise<MyVote[]> {
    return toVotes(await call<VoteRow[] | null>(this.db, "member_my_votes", { p_room_code: code }));
  }

  memberSubmitSlip(code: string, i: SlipInput): Promise<string> {
    return call<string>(this.db, "member_submit_slip", { p_room_code: code, p_target_id: i.targetId, p_went_well: i.wentWell, p_try_next: i.tryNext, p_writer_name: i.writerName });
  }

  memberRateMeeting(code: string, i: RatingInput): Promise<string> {
    return call<string>(this.db, "member_rate_meeting", { p_room_code: code, p_stars: i.stars, p_enjoyed: i.enjoyed, p_improve: i.improve, p_come_again: i.comeAgain, p_name: i.name });
  }

  async memberMyFeedbackSlips(): Promise<MyFeedbackSlip[]> {
    type Row = { slip_id: string; meeting_number: number; meeting_title: string; meeting_starts_at: string; went_well: string | null; try_next: string | null; writer_name: string | null; created_at: string };
    const rows = await call<Row[] | null>(this.db, "member_my_feedback_slips");
    return (rows ?? []).map((r) => ({
      slipId: r.slip_id,
      meetingNumber: r.meeting_number,
      meetingTitle: r.meeting_title,
      meetingStartsAt: iso(r.meeting_starts_at),
      wentWell: r.went_well,
      tryNext: r.try_next,
      writerName: r.writer_name,
      createdAt: iso(r.created_at),
    }));
  }

  async memberMeetingRoom(number: number): Promise<HostRoom> {
    const r = await call<HostJson>(this.db, "member_meeting_room", { p_meeting_number: number });
    return {
      meetingId: r.meeting_id,
      meetingNumber: r.meeting_number,
      title: r.title,
      status: r.status,
      startsAt: iso(r.starts_at),
      indiaDate: r.india_date,
      windowEndsOn: r.window_ends_on,
      roomCode: r.room_code,
      votingStatus: r.voting_status,
      votingOpenedAt: isoOrNull(r.voting_opened_at),
      votingClosedAt: isoOrNull(r.voting_closed_at),
      autoCloseAt: iso(r.auto_close_at),
      candidates: (r.candidates ?? []).map((c) => ({ candidateId: c.candidate_id, category: c.category, name: c.name, personId: c.person_id })),
      winners: (r.winners ?? []).map((w) => ({ category: w.category, candidateName: w.candidate_name, personId: w.person_id })),
    };
  }

  async memberMyRooms(): Promise<MyRoom[]> {
    type Row = { meeting_id: string; meeting_number: number; title: string; starts_at: string; voting_status: VotingStatus };
    const rows = await call<Row[] | null>(this.db, "member_my_rooms");
    return (rows ?? []).map((r) => ({ meetingId: r.meeting_id, meetingNumber: r.meeting_number, title: r.title, startsAt: iso(r.starts_at), votingStatus: r.voting_status }));
  }

  async fillCandidates(number: number): Promise<number> {
    return Number(await call<number>(this.db, "member_fill_candidates", { p_meeting_number: number }));
  }

  addCandidate(number: number, category: VoteCategory, name: string): Promise<string> {
    return call<string>(this.db, "member_add_candidate", { p_meeting_number: number, p_category: category, p_name: name });
  }

  async renameCandidate(candidateId: string, name: string): Promise<void> {
    await call(this.db, "member_rename_candidate", { p_candidate_id: candidateId, p_name: name });
  }

  async removeCandidate(candidateId: string): Promise<void> {
    await call(this.db, "member_remove_candidate", { p_candidate_id: candidateId });
  }

  setVoting(number: number, status: "open" | "closed"): Promise<VotingStatus> {
    return call<VotingStatus>(this.db, "member_set_voting", { p_meeting_number: number, p_status: status });
  }

  async voteResults(number: number): Promise<VoteResult[]> {
    type Row = { category: VoteCategory; candidate_id: string; name: string; person_id: string | null; votes: number | string; not_in_time?: boolean | null };
    const rows = await call<Row[] | null>(this.db, "member_vote_results", { p_meeting_number: number });
    return (rows ?? []).map((r) => ({ category: r.category, candidateId: r.candidate_id, name: r.name, personId: r.person_id, votes: Number(r.votes), notInTime: r.not_in_time === true }));
  }

  async saveWinner(number: number, category: VoteCategory, candidateId: string | null): Promise<void> {
    await call(this.db, "member_save_winner", { p_meeting_number: number, p_category: category, p_candidate_id: candidateId });
  }
}
