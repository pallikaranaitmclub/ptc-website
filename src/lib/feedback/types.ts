/**
 * Meeting feedback and voting as the app sees it
 * (supabase/migrations/20261221090000_feedback_voting.sql, docs/database.md
 * "Meeting feedback and voting"). One room code per meeting opens /m/<code>:
 * Vote, Feedback slips and Rate the meeting. Two adapters implement the
 * doors: supabase.ts (the real functions) and fake.ts (tests and local runs).
 */

export const VOTE_CATEGORIES = ["best_speaker", "best_evaluator", "best_table_topics", "best_role_player"] as const;
export type VoteCategory = (typeof VOTE_CATEGORIES)[number];

export const CATEGORY_LABELS: Record<VoteCategory, string> = {
  best_speaker: "Best Prepared Speaker",
  best_evaluator: "Best Evaluator",
  best_table_topics: "Best Table Topics Speaker",
  best_role_player: "Best Role Player",
};

export const isVoteCategory = (v: unknown): v is VoteCategory => typeof v === "string" && (VOTE_CATEGORIES as readonly string[]).includes(v);

/** The room code in /m/<code>: 16 lower-case hex characters. */
export const isRoomCode = (v: unknown): v is string => typeof v === "string" && /^[0-9a-f]{16}$/.test(v);

export type VotingStatus = "not_open" | "open" | "closed";
export type ComeAgain = "yes" | "maybe" | "no";
export const COME_AGAIN: readonly ComeAgain[] = ["yes", "maybe", "no"];

/** Limits of the doors (characters as Postgres counts them). */
export const FEEDBACK_LIMITS = { slipText: 500, ratingText: 1000, name: 100 } as const;

/** public_meeting_room(code): what anyone with the code sees. */
export type PublicRoom = {
  meetingNumber: number;
  title: string;
  /** ISO UTC */
  startsAt: string;
  /** YYYY-MM-DD, India */
  indiaDate: string;
  /** The India date has come: slips and ratings are taken. */
  windowOpen: boolean;
  windowEndsOn: string;
  /** Check-in is open: the meeting's India date is today (meeting-day tools). */
  checkInOpen: boolean;
  votingStatus: VotingStatus;
  membersOnly: boolean;
  /** Only while voting is open. */
  candidates: { candidateId: string; category: VoteCategory; name: string }[];
  /**
   * The meeting's speakers who are members with a login (from the roles, not
   * the ballot), once windowOpen. targetId is opaque (a slot or T360 role id);
   * the server resolves it to the person.
   */
  slipTargets: { targetId: string; fullName: string }[];
};

/** One choice on a ballot (room_my_votes, member_my_votes). */
export type MyVote = { category: VoteCategory; candidateId: string };

export type HostCandidate = { candidateId: string; category: VoteCategory; name: string; personId: string | null };

/** member_meeting_room(number): the host screen. */
export type HostRoom = {
  meetingId: string;
  meetingNumber: number;
  title: string;
  status: string;
  startsAt: string;
  indiaDate: string;
  windowEndsOn: string;
  roomCode: string;
  votingStatus: VotingStatus;
  votingOpenedAt: string | null;
  votingClosedAt: string | null;
  autoCloseAt: string;
  candidates: HostCandidate[];
  winners: { category: VoteCategory; candidateName: string; personId: string | null }[];
};

/**
 * One row of member_vote_results. notInTime: the Timer recorded this
 * candidate Under or Over in the matching kind (a tag only; the TMOD decides).
 */
export type VoteResult = { category: VoteCategory; candidateId: string; name: string; personId: string | null; votes: number; notInTime: boolean };

/** One row of member_my_rooms. */
export type MyRoom = { meetingId: string; meetingNumber: number; title: string; startsAt: string; votingStatus: VotingStatus };

/** One row of member_my_feedback_slips. */
export type MyFeedbackSlip = {
  slipId: string;
  meetingNumber: number;
  meetingTitle: string;
  meetingStartsAt: string;
  wentWell: string | null;
  tryNext: string | null;
  writerName: string | null;
  createdAt: string;
};

export type SlipInput = { targetId: string; wentWell: string | null; tryNext: string | null; writerName: string | null };
export type RatingInput = { stars: number; enjoyed: string | null; improve: string | null; comeAgain: ComeAgain | null; name: string | null };

/** The doors the server calls for a guest, with the forms gate secret. */
export interface RoomGateDoors {
  /** null for an unknown, malformed, draft or expired code. */
  publicMeetingRoom(code: string): Promise<PublicRoom | null>;
  roomCastVote(args: { gateSecret: string; ipHash: string; code: string; ballotToken: string; category: VoteCategory; candidateId: string }): Promise<void>;
  roomMyVotes(args: { gateSecret: string; code: string; ballotToken: string }): Promise<MyVote[]>;
  /** Returns the slip id. */
  roomSubmitSlip(args: { gateSecret: string; ipHash: string; code: string } & SlipInput): Promise<string>;
  /** Returns the rating id (the same one when the token rates again). */
  roomRateMeeting(args: { gateSecret: string; ipHash: string; code: string; ballotToken: string } & RatingInput): Promise<string>;
}

/** The doors a signed-in login calls as itself (auth.uid()). */
export interface RoomSessionDoors {
  /** The login is linked to a person (a member who votes as themselves). */
  isLinkedMember(): Promise<boolean>;
  memberCastVote(code: string, category: VoteCategory, candidateId: string): Promise<void>;
  memberMyVotes(code: string): Promise<MyVote[]>;
  memberSubmitSlip(code: string, input: SlipInput): Promise<string>;
  memberRateMeeting(code: string, input: RatingInput): Promise<string>;
  memberMyFeedbackSlips(): Promise<MyFeedbackSlip[]>;
  // The meeting's TMOD or an admin:
  memberMeetingRoom(meetingNumber: number): Promise<HostRoom>;
  memberMyRooms(): Promise<MyRoom[]>;
  fillCandidates(meetingNumber: number): Promise<number>;
  addCandidate(meetingNumber: number, category: VoteCategory, name: string): Promise<string>;
  renameCandidate(candidateId: string, name: string): Promise<void>;
  removeCandidate(candidateId: string): Promise<void>;
  setVoting(meetingNumber: number, status: "open" | "closed"): Promise<VotingStatus>;
  voteResults(meetingNumber: number): Promise<VoteResult[]>;
  /** A null candidate clears the category's winner. */
  saveWinner(meetingNumber: number, category: VoteCategory, candidateId: string | null): Promise<void>;
}

/**
 * A refused or failed door, by the reason the database raised (the error
 * message of its PTxxx code) or the kind of failure. `detail` is the field
 * name of a PT400 invalid_input.
 */
export type RoomErrorReason =
  | "gate"
  | "invalid_input"
  | "rate_limited"
  | "signed_out"
  | "no_linked_person"
  | "room_not_found"
  | "room_not_open"
  | "voting_not_open"
  | "members_only"
  | "meeting_not_found"
  | "not_room_host"
  | "candidate_not_found"
  | "voting_started"
  | "duplicate_candidate"
  | "voting_auto_closed"
  | "voting_closed"
  | "too_early"
  | "no_candidates"
  | "voting_not_closed"
  | "room_closed"
  // Meeting-day tools (src/lib/meeting-day):
  | "check_in_closed"
  | "not_meeting_role"
  | "sheet_closed"
  | "not_added_row"
  | "entry_not_found"
  | "admin_only"
  | "unavailable";

export class RoomError extends Error {
  constructor(
    public readonly reason: RoomErrorReason,
    public readonly detail: string | null = null,
  ) {
    super(`${reason}${detail ? ` (${detail})` : ""}`);
    this.name = "RoomError";
  }
}

/** Checks the shape, not instanceof (the server can load this module more than once). */
export function isRoomError(e: unknown): e is RoomError {
  return typeof e === "object" && e !== null && (e as { name?: unknown }).name === "RoomError" && typeof (e as { reason?: unknown }).reason === "string";
}

const KNOWN: Record<string, RoomErrorReason> = {
  PT403_gate_not_configured: "gate",
  PT403_gate_rejected: "gate",
  PT403_members_only: "members_only",
  PT403_not_room_host: "not_room_host",
  PT404_room_not_found: "room_not_found",
  PT404_no_linked_person: "no_linked_person",
  PT404_meeting_not_found: "meeting_not_found",
  PT404_candidate_not_found: "candidate_not_found",
  PT409_voting_not_open: "voting_not_open",
  PT409_room_not_open: "room_not_open",
  PT409_voting_started: "voting_started",
  PT409_duplicate_candidate: "duplicate_candidate",
  PT409_voting_auto_closed: "voting_auto_closed",
  PT409_voting_closed: "voting_closed",
  PT409_too_early: "too_early",
  PT409_no_candidates: "no_candidates",
  PT409_voting_not_closed: "voting_not_closed",
  PT409_room_closed: "room_closed",
  PT409_check_in_closed: "check_in_closed",
  PT403_not_meeting_role: "not_meeting_role",
  PT409_sheet_closed: "sheet_closed",
  PT409_not_added_row: "not_added_row",
  PT404_entry_not_found: "entry_not_found",
  PT403_admin_only: "admin_only",
};

/**
 * A PostgREST error as a RoomError. PostgREST passes the SQLSTATE in `code`,
 * the raised text in `message` and the detail in `details`
 * (https://docs.postgrest.org/en/stable/references/errors.html).
 */
export function toRoomError(error: { code?: string; message?: string; details?: string | null } | null): RoomError {
  const code = error?.code ?? "";
  const message = error?.message ?? "";
  const known = KNOWN[`${code}_${message}`];
  if (known) return new RoomError(known);
  if (code === "PT400") return new RoomError("invalid_input", error?.details || null);
  if (code === "PT429") return new RoomError("rate_limited");
  if (code === "42501" || code === "PGRST301" || code === "PGRST302" || code === "PGRST303") return new RoomError("signed_out");
  return new RoomError("unavailable");
}
