/**
 * Meeting-day tools as the app sees it (supabase/migrations/20261222090000_meeting_day.sql,
 * docs/database.md "Meeting-day tools"): QR check-in on /m/<code>, the
 * host's attendance list, the Timer's and the Ah-Counter's sheets, and a
 * member's own stats. Two adapters implement the doors: supabase.ts (the
 * real functions) and fake.ts (tests and local runs). Refusals are
 * RoomError (src/lib/feedback/types.ts), the same as the room's other doors.
 */

export const TIMER_KINDS = ["ice_breaker", "speech", "educational", "table_topics", "evaluator", "general_evaluator"] as const;
export type TimerKind = (typeof TIMER_KINDS)[number];
export const isTimerKind = (v: unknown): v is TimerKind => typeof v === "string" && (TIMER_KINDS as readonly string[]).includes(v);

export const TIMER_KIND_LABELS: Record<TimerKind, string> = {
  ice_breaker: "Ice Breaker",
  speech: "Prepared speech",
  educational: "Educational",
  table_topics: "Table Topics",
  evaluator: "Evaluator",
  general_evaluator: "General Evaluator",
};

export type TimerResult = "under" | "within" | "over";
export const RESULT_LABELS: Record<TimerResult, string> = { under: "Under", within: "Within", over: "Over" };

export const FILLER_WORDS = ["ah", "um", "er", "so", "and", "like", "you_know", "repeat", "other"] as const;
export type FillerWord = (typeof FILLER_WORDS)[number];
export const isFillerWord = (v: unknown): v is FillerWord => typeof v === "string" && (FILLER_WORDS as readonly string[]).includes(v);
export const FILLER_LABELS: Record<FillerWord, string> = {
  ah: "Ah",
  um: "Um",
  er: "Er",
  so: "So",
  and: "And",
  like: "Like",
  you_know: "You know",
  repeat: "Repeat",
  other: "Other",
};
export type FillerCounts = Record<FillerWord, number> & { total: number };

/** What happened at a guest check-in (room_guest_check_in). */
export type CheckInOutcome = "came" | "came_again" | "new" | "already";
export const CHECK_IN_OUTCOMES: readonly CheckInOutcome[] = ["came", "came_again", "new", "already"];

/** member_check_in */
export type MemberCheckIn = { checkedInAt: string; already: boolean };

/** member_meeting_attendance: guests by first name for the TMOD; admins also get fullName, stage and registrationId. */
export type Attendance = {
  meetingNumber: number;
  indiaDate: string;
  checkInOpen: boolean;
  counts: { members: number; guests: number };
  membersIn: { personId: string; fullName: string; checkedInAt: string; how: "self" | "host" }[];
  membersNotIn: { personId: string; fullName: string }[];
  guests: { firstName: string; checkedInAt: string; fullName?: string; stage?: string; registrationId?: string }[];
};

/** One row of the timer sheet. rowKey is what goes back to the server. */
export type TimerRow = {
  rowKey: string;
  entryId: string | null;
  name: string;
  kind: TimerKind;
  greenSeconds: number;
  yellowSeconds: number;
  redSeconds: number;
  durationSeconds: number | null;
  result: TimerResult | null;
  /** Added by hand: only these can be removed. */
  added: boolean;
};

import type { RoleReport } from "@/lib/recap/role-report";
import type { MeetingRecap, PersonHistory } from "@/lib/recap/types";

export type SheetMeeting = { meetingNumber: number; title: string; startsAt: string; indiaDate: string };
export type TimerSheet = SheetMeeting & { rows: TimerRow[] };

export type AhRow = { rowKey: string; entryId: string | null; name: string; counts: FillerCounts; added: boolean };
export type AhSheet = SheetMeeting & { rows: AhRow[] };

/** member_my_meeting_stats: the member's own rows, newest meeting first. */
export type MyMeetingStats = {
  meetingNumber: number;
  title: string;
  startsAt: string;
  timings: { kind: TimerKind; durationSeconds: number; greenSeconds: number; yellowSeconds: number; redSeconds: number; result: TimerResult }[];
  fillers: FillerCounts | null;
}[];

/** member_my_meeting_tools: meetings this week where the member is Timer, Ah-Counter or Grammarian. */
export const MEETING_TOOLS = ["timer", "ah_counter", "grammarian"] as const;
export type MeetingTool = (typeof MEETING_TOOLS)[number];
export type MyMeetingTool = { meetingNumber: number; startsAt: string; tool: MeetingTool };

/**
 * The Grammarian's screen (supabase/migrations/20261223090000_grammarian.sql):
 * the word of the day and notes per speaker. fromBooking: the word is the one
 * on the Grammarian's booking, not yet saved on this screen.
 */
export type GrammarWord = { word: string; meaning: string | null; example: string | null; fromBooking: boolean };
export type GrammarRow = { rowKey: string; entryId: string | null; name: string; wordUses: number; goodUse: string | null; toImprove: string | null; added: boolean };
export type GrammarSheet = SheetMeeting & { word: GrammarWord | null; rows: GrammarRow[] };

/** member_my_grammar_notes: the member's own Grammarian notes, newest meeting first. */
export type MyGrammarNotes = { meetingNumber: number; title: string; startsAt: string; word: string | null; wordUses: number; goodUse: string | null; toImprove: string | null }[];

export type GuestCheckInInput = {
  fullName: string;
  phone: string;
  email: string | null;
  heardFrom: string | null;
  consent: boolean;
  emailOptIn: boolean;
};

/** The guest door, called by the server with the forms gate secret. */
export interface DayGateDoors {
  roomGuestCheckIn(args: { gateSecret: string; ipHash: string; code: string } & GuestCheckInInput): Promise<CheckInOutcome>;
}

/** The doors a signed-in login calls as itself (auth.uid()); the database decides who may. */
export interface DaySessionDoors {
  memberCheckIn(code: string): Promise<MemberCheckIn>;
  memberMyCheckIn(code: string): Promise<string | null>;
  attendance(meetingNumber: number): Promise<Attendance>;
  markPresent(meetingNumber: number, personId: string): Promise<void>;
  unmarkPresent(meetingNumber: number, personId: string): Promise<void>;
  timerSheet(meetingNumber: number): Promise<TimerSheet>;
  /** Returns the entry id. A null duration clears the time. */
  timerSave(meetingNumber: number, rowKey: string, limits: { green: number; yellow: number; red: number }, durationSeconds: number | null): Promise<string>;
  timerAdd(meetingNumber: number, name: string, kind: TimerKind): Promise<string>;
  timerRemove(entryId: string): Promise<void>;
  ahSheet(meetingNumber: number): Promise<AhSheet>;
  ahBump(meetingNumber: number, rowKey: string, word: FillerWord, delta: 1 | -1): Promise<FillerCounts>;
  ahAdd(meetingNumber: number, name: string): Promise<string>;
  ahRemove(entryId: string): Promise<void>;
  myStats(): Promise<MyMeetingStats>;
  myTools(): Promise<MyMeetingTool[]>;
  grammarSheet(meetingNumber: number): Promise<GrammarSheet>;
  /** The word is required; a blank meaning or example clears it. */
  grammarWordSave(meetingNumber: number, word: { word: string; meaning: string | null; example: string | null }): Promise<void>;
  /** One tap on a row: +1 or -1 to the times it used the word (0 to 99). Returns the new count. */
  grammarBump(meetingNumber: number, rowKey: string, delta: 1 | -1): Promise<number>;
  /** Saves a row's two notes; blank clears. The count is left alone. Returns the entry id. */
  grammarSave(meetingNumber: number, rowKey: string, notes: { goodUse: string | null; toImprove: string | null }): Promise<string>;
  grammarAdd(meetingNumber: number, name: string): Promise<string>;
  grammarRemove(entryId: string): Promise<void>;
  myGrammarNotes(): Promise<MyGrammarNotes>;
  // Recaps and history (src/lib/recap):
  /** member_meeting_recap: the TMOD's or an admin's recap with full names. */
  meetingRecap(meetingNumber: number): Promise<MeetingRecap>;
  /** member_my_history: null when the login is not linked to a person. */
  myHistory(): Promise<PersonHistory | null>;
  /** admin_member_history: admins only. */
  memberHistory(personId: string): Promise<PersonHistory>;
  /** admin_role_report: roles per member in the last 3 and 6 months; admins only. */
  roleReport(): Promise<RoleReport>;
}
