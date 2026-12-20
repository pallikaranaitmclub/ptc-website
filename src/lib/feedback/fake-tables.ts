/**
 * The feedback and voting tables in the fake store (tests and local runs
 * only), named and shaped as in 20261221090000_feedback_voting.sql. The two
 * private tables (ballots, votes, rating authors) are here too because the
 * fake plays the database; nothing outside fake.ts reads them.
 */
import type { ComeAgain, VoteCategory, VotingStatus } from "./types";

export type FakeMeetingRoomRow = {
  meeting_id: string;
  /** 16 lower-case hex characters. */
  code: string;
  voting_status: VotingStatus;
  voting_opened_at: string | null;
  voting_closed_at: string | null;
  /** Stored when voting opens: the start plus 4 hours, as it was then. Missing in old fake files. */
  voting_close_at?: string | null;
};

export type FakeVoteCandidateRow = { id: string; meeting_id: string; category: VoteCategory; name: string; person_id: string | null };

/** private.vote_ballots: a member's person or the sha256 of a guest's ballot token, never both. */
export type FakeVoteBallotRow = { id: string; meeting_id: string; person_id: string | null; token_hash: string | null };

/** private.votes */
export type FakeVoteRow = { ballot_id: string; meeting_id: string; category: VoteCategory; candidate_id: string };

export type FakeVoteWinnerRow = { id: string; meeting_id: string; category: VoteCategory; candidate_name: string; person_id: string | null };

export type FakeFeedbackSlipRow = {
  id: string;
  meeting_id: string;
  speaker_person_id: string;
  went_well: string | null;
  try_next: string | null;
  writer_name: string | null;
  created_at: string;
};

export type FakeMeetingRatingRow = {
  id: string;
  meeting_id: string;
  stars: number;
  enjoyed: string | null;
  improve: string | null;
  come_again: ComeAgain | null;
  name: string | null;
  is_member: boolean;
  created_at: string;
  updated_at: string;
};

/** private.meeting_rating_authors: p:<person id> or t:<token hash>. */
export type FakeRatingAuthorRow = { rating_id: string; meeting_id: string; author_key: string };

export type FeedbackFakeTables = {
  meeting_rooms: FakeMeetingRoomRow[];
  vote_candidates: FakeVoteCandidateRow[];
  vote_ballots: FakeVoteBallotRow[];
  votes: FakeVoteRow[];
  vote_winners: FakeVoteWinnerRow[];
  feedback_slips: FakeFeedbackSlipRow[];
  meeting_ratings: FakeMeetingRatingRow[];
  meeting_rating_authors: FakeRatingAuthorRow[];
};

export function emptyFeedbackTables(): FeedbackFakeTables {
  return { meeting_rooms: [], vote_candidates: [], vote_ballots: [], votes: [], vote_winners: [], feedback_slips: [], meeting_ratings: [], meeting_rating_authors: [] };
}
