/**
 * Meeting recaps and member history as the app sees them
 * (supabase/migrations/20261224090000_recap_history.sql, docs/database.md
 * "Recaps and history"). Nothing is typed in for them: they are read from
 * the roles, the vote winners, the attendance and the awards.
 */
import type { VoteCategory } from "@/lib/feedback/types";

/** One held role of a meeting. `name` and the path details come only from the TMOD's or an admin's door. */
export type RecapRole = {
  roleName: string;
  /** The meeting-day kind (tmod, speech, evaluator, ...) or null for any other role. */
  kind: string | null;
  /** The public name: a consenting person's full name, "Guest", or null (name not shown). */
  displayName: string | null;
  speechTitle: string | null;
  /** Full name (guests and T360 names too); TMOD and admins only. */
  name?: string | null;
  pathwaysPath?: string | null;
  pathwaysLevel?: number | null;
  project?: string | null;
};

export type RecapWinner = { category: VoteCategory; displayName: string | null; name?: string | null };

export type MeetingRecap = {
  number: number;
  title: string;
  theme: string | null;
  /** ISO UTC */
  startsAt: string;
  endsAt: string | null;
  ended: boolean;
  roles: RecapRole[];
  winners: RecapWinner[];
  attendance: { members: number; guests: number };
  /** The Grammarian's word of the day, or null. */
  word: string | null;
};

export type HistoryRole = {
  meetingNumber: number | null;
  /** YYYY-MM-DD, India */
  meetingDate: string;
  title: string | null;
  roleName: string;
  kind: string | null;
  speechTitle: string | null;
  pathwaysPath: string | null;
  pathwaysLevel: number | null;
  project: string | null;
};

export type PersonHistory = {
  roles: HistoryRole[];
  attendance: { meetingNumber: number; meetingDate: string; checkedInAt: string }[];
  wins: { meetingNumber: number; meetingDate: string; category: VoteCategory }[];
  awards: { title: string; category: string; awardedOn: string; meetingNumber: number | null }[];
};

/** The recap and history doors a signed-in login calls as itself; the database decides who may. */
export interface RecapSessionDoors {
  /** member_meeting_recap: the TMOD's or an admin's recap with full names. */
  meetingRecap(meetingNumber: number): Promise<MeetingRecap>;
  /** member_my_history: null when the login is not linked to a person. */
  myHistory(): Promise<PersonHistory | null>;
  /** admin_member_history: admins only. */
  memberHistory(personId: string): Promise<PersonHistory>;
}
