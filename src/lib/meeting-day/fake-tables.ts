/**
 * The meeting-day tables in the fake store (tests and local runs only),
 * named and shaped as in 20261222090000_meeting_day.sql.
 */
import type { TimerKind } from "./types";

export type FakeAttendanceRow = { id: string; meeting_id: string; person_id: string; checked_in_at: string; how: "self" | "host" };

export type FakeGuestCheckinRow = { id: string; meeting_id: string; registration_id: string; checked_in_at: string };

export type FakeTimerEntryRow = {
  id: string;
  meeting_id: string;
  person_id: string | null;
  /** slot:<id>, t360:<id> or cand:<id>; null for a row added by hand. */
  source_key: string | null;
  name: string;
  kind: TimerKind;
  green_seconds: number;
  yellow_seconds: number;
  red_seconds: number;
  duration_seconds: number | null;
  added_by_timer: boolean;
  created_at: string;
};

export type FakeAhEntryRow = {
  id: string;
  meeting_id: string;
  person_id: string | null;
  source_key: string | null;
  name: string;
  ah_count: number;
  um_count: number;
  er_count: number;
  so_count: number;
  and_count: number;
  like_count: number;
  you_know_count: number;
  repeat_count: number;
  other_count: number;
  added_by_counter: boolean;
  created_at: string;
};

/** As 20261223090000_grammarian.sql. */
export type FakeGrammarWordRow = { id: string; meeting_id: string; word: string; meaning: string | null; example: string | null };

export type FakeGrammarEntryRow = {
  id: string;
  meeting_id: string;
  person_id: string | null;
  source_key: string | null;
  name: string;
  word_uses: number;
  good_use: string | null;
  to_improve: string | null;
  added_by_grammarian: boolean;
  created_at: string;
};

export type MeetingDayFakeTables = {
  meeting_attendance: FakeAttendanceRow[];
  meeting_guest_checkins: FakeGuestCheckinRow[];
  timer_entries: FakeTimerEntryRow[];
  ah_counter_entries: FakeAhEntryRow[];
  grammarian_words: FakeGrammarWordRow[];
  grammarian_entries: FakeGrammarEntryRow[];
};

export function emptyMeetingDayTables(): MeetingDayFakeTables {
  return { meeting_attendance: [], meeting_guest_checkins: [], timer_entries: [], ah_counter_entries: [], grammarian_words: [], grammarian_entries: [] };
}
