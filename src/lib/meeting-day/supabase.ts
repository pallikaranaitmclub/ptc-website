import type { RpcClient } from "@/lib/feedback/supabase";
import { RoomError, toRoomError } from "@/lib/feedback/types";
import { historyFromJson, recapFromJson } from "@/lib/recap/parse";
import { roleReportFromJson, type RoleReport } from "@/lib/recap/role-report";
import type { MeetingRecap, PersonHistory } from "@/lib/recap/types";
import {
  CHECK_IN_OUTCOMES,
  type AhSheet,
  type Attendance,
  type CheckInOutcome,
  type DayGateDoors,
  type DaySessionDoors,
  type FillerCounts,
  type FillerWord,
  type GrammarSheet,
  type MemberCheckIn,
  type MeetingTool,
  type MyGrammarNotes,
  type MyMeetingStats,
  type MyMeetingTool,
  type TimerKind,
  type TimerResult,
  type TimerSheet,
} from "./types";

/**
 * The real meeting-day doors through supabase-js rpc(). The guest door runs
 * with the anon (publishable) key and the forms gate secret; the member,
 * host and role doors with the signed-in login's own session. The
 * service-role key is never used.
 */

async function call<T>(db: RpcClient, fn: string, args?: Record<string, unknown>): Promise<T> {
  const { data, error } = await db.rpc(fn, args);
  if (error) throw toRoomError(error as { code?: string; message?: string; details?: string | null });
  return data as T;
}

const iso = (v: string) => new Date(v).toISOString();

export class SupabaseDayGate implements DayGateDoors {
  constructor(private readonly db: RpcClient) {}

  async roomGuestCheckIn(a: Parameters<DayGateDoors["roomGuestCheckIn"]>[0]): Promise<CheckInOutcome> {
    const out = await call<string>(this.db, "room_guest_check_in", {
      p_gate_secret: a.gateSecret,
      p_ip_hash: a.ipHash,
      p_room_code: a.code,
      p_full_name: a.fullName,
      p_phone: a.phone,
      p_email: a.email,
      p_heard_from: a.heardFrom,
      p_consent: a.consent,
      p_email_opt_in: a.emailOptIn,
    });
    if (!(CHECK_IN_OUTCOMES as readonly string[]).includes(out)) throw new RoomError("unavailable");
    return out as CheckInOutcome;
  }
}

type SheetJson<R> = { meeting_number: number; title: string; starts_at: string; india_date: string; rows: R[] | null };
type TimerRowJson = {
  row_key: string;
  entry_id: string | null;
  name: string;
  kind: TimerKind;
  green_seconds: number;
  yellow_seconds: number;
  red_seconds: number;
  duration_seconds: number | null;
  result: TimerResult | null;
  added: boolean;
};
type AhRowJson = { row_key: string; entry_id: string | null; name: string; counts: FillerCounts; added: boolean };

const sheetMeeting = <R>(s: SheetJson<R>) => ({ meetingNumber: s.meeting_number, title: s.title, startsAt: iso(s.starts_at), indiaDate: s.india_date });

export class SupabaseDaySession implements DaySessionDoors {
  constructor(private readonly db: RpcClient) {}

  async memberCheckIn(code: string): Promise<MemberCheckIn> {
    const r = await call<{ checked_in_at: string; already: boolean }>(this.db, "member_check_in", { p_room_code: code });
    return { checkedInAt: iso(r.checked_in_at), already: r.already === true };
  }

  async memberMyCheckIn(code: string): Promise<string | null> {
    const r = await call<string | null>(this.db, "member_my_check_in", { p_room_code: code });
    return r ? iso(r) : null;
  }

  async attendance(number: number): Promise<Attendance> {
    type Json = {
      meeting_number: number;
      india_date: string;
      check_in_open: boolean;
      counts: { members: number; guests: number };
      members_in: { person_id: string; full_name: string; checked_in_at: string; how: "self" | "host" }[] | null;
      members_not_in: { person_id: string; full_name: string }[] | null;
      guests: { first_name: string; checked_in_at: string; full_name?: string; stage?: string; registration_id?: string }[] | null;
    };
    const r = await call<Json>(this.db, "member_meeting_attendance", { p_meeting_number: number });
    return {
      meetingNumber: r.meeting_number,
      indiaDate: r.india_date,
      checkInOpen: r.check_in_open,
      counts: { members: Number(r.counts.members), guests: Number(r.counts.guests) },
      membersIn: (r.members_in ?? []).map((m) => ({ personId: m.person_id, fullName: m.full_name, checkedInAt: iso(m.checked_in_at), how: m.how })),
      membersNotIn: (r.members_not_in ?? []).map((m) => ({ personId: m.person_id, fullName: m.full_name })),
      guests: (r.guests ?? []).map((g) => ({
        firstName: g.first_name,
        checkedInAt: iso(g.checked_in_at),
        ...(g.full_name !== undefined ? { fullName: g.full_name, stage: g.stage, registrationId: g.registration_id } : {}),
      })),
    };
  }

  async markPresent(number: number, personId: string): Promise<void> {
    await call(this.db, "member_mark_present", { p_meeting_number: number, p_person_id: personId });
  }

  async unmarkPresent(number: number, personId: string): Promise<void> {
    await call(this.db, "member_unmark_present", { p_meeting_number: number, p_person_id: personId });
  }

  async timerSheet(number: number): Promise<TimerSheet> {
    const s = await call<SheetJson<TimerRowJson>>(this.db, "member_timer_sheet", { p_meeting_number: number });
    return {
      ...sheetMeeting(s),
      rows: (s.rows ?? []).map((r) => ({
        rowKey: r.row_key,
        entryId: r.entry_id,
        name: r.name,
        kind: r.kind,
        greenSeconds: r.green_seconds,
        yellowSeconds: r.yellow_seconds,
        redSeconds: r.red_seconds,
        durationSeconds: r.duration_seconds,
        result: r.result,
        added: r.added === true,
      })),
    };
  }

  timerSave(number: number, rowKey: string, limits: { green: number; yellow: number; red: number }, duration: number | null): Promise<string> {
    return call<string>(this.db, "member_timer_save", {
      p_meeting_number: number,
      p_row_key: rowKey,
      p_green: limits.green,
      p_yellow: limits.yellow,
      p_red: limits.red,
      p_duration: duration,
    });
  }

  timerAdd(number: number, name: string, kind: TimerKind): Promise<string> {
    return call<string>(this.db, "member_timer_add", { p_meeting_number: number, p_name: name, p_kind: kind });
  }

  async timerRemove(entryId: string): Promise<void> {
    await call(this.db, "member_timer_remove", { p_entry_id: entryId });
  }

  async ahSheet(number: number): Promise<AhSheet> {
    const s = await call<SheetJson<AhRowJson>>(this.db, "member_ah_sheet", { p_meeting_number: number });
    return { ...sheetMeeting(s), rows: (s.rows ?? []).map((r) => ({ rowKey: r.row_key, entryId: r.entry_id, name: r.name, counts: r.counts, added: r.added === true })) };
  }

  ahBump(number: number, rowKey: string, word: FillerWord, delta: 1 | -1): Promise<FillerCounts> {
    return call<FillerCounts>(this.db, "member_ah_bump", { p_meeting_number: number, p_row_key: rowKey, p_word: word, p_delta: delta });
  }

  ahAdd(number: number, name: string): Promise<string> {
    return call<string>(this.db, "member_ah_add", { p_meeting_number: number, p_name: name });
  }

  async ahRemove(entryId: string): Promise<void> {
    await call(this.db, "member_ah_remove", { p_entry_id: entryId });
  }

  async myStats(): Promise<MyMeetingStats> {
    type Json = {
      meeting_number: number;
      title: string;
      starts_at: string;
      timings: { kind: TimerKind; duration_seconds: number; green_seconds: number; yellow_seconds: number; red_seconds: number; result: TimerResult }[] | null;
      fillers: FillerCounts | null;
    };
    const rows = await call<Json[] | null>(this.db, "member_my_meeting_stats");
    return (rows ?? []).map((m) => ({
      meetingNumber: m.meeting_number,
      title: m.title,
      startsAt: iso(m.starts_at),
      timings: (m.timings ?? []).map((t) => ({ kind: t.kind, durationSeconds: t.duration_seconds, greenSeconds: t.green_seconds, yellowSeconds: t.yellow_seconds, redSeconds: t.red_seconds, result: t.result })),
      fillers: m.fillers,
    }));
  }

  async meetingRecap(number: number): Promise<MeetingRecap> {
    const r = recapFromJson(await call<unknown>(this.db, "member_meeting_recap", { p_number: number }));
    if (!r) throw new RoomError("meeting_not_found");
    return r;
  }

  async myHistory(): Promise<PersonHistory | null> {
    return historyFromJson(await call<unknown>(this.db, "member_my_history"));
  }

  async memberHistory(personId: string): Promise<PersonHistory> {
    return historyFromJson(await call<unknown>(this.db, "admin_member_history", { p_person_id: personId })) ?? { roles: [], attendance: [], wins: [], awards: [] };
  }

  async roleReport(): Promise<RoleReport> {
    const r = roleReportFromJson(await call<unknown>(this.db, "admin_role_report"));
    if (!r) throw new RoomError("unavailable");
    return r;
  }

  async myTools(): Promise<MyMeetingTool[]> {
    const rows = await call<{ meeting_number: number; starts_at: string; tool: MeetingTool }[] | null>(this.db, "member_my_meeting_tools");
    return (rows ?? []).map((r) => ({ meetingNumber: r.meeting_number, startsAt: iso(r.starts_at), tool: r.tool }));
  }

  async grammarSheet(number: number): Promise<GrammarSheet> {
    type RowJson = { row_key: string; entry_id: string | null; name: string; word_uses: number; good_use: string | null; to_improve: string | null; added: boolean };
    type WordJson = { word: string; meaning: string | null; example: string | null; from_booking: boolean } | null;
    const s = await call<SheetJson<RowJson> & { word: WordJson }>(this.db, "member_grammarian_sheet", { p_meeting_number: number });
    return {
      ...sheetMeeting(s),
      word: s.word ? { word: s.word.word, meaning: s.word.meaning ?? null, example: s.word.example ?? null, fromBooking: s.word.from_booking === true } : null,
      rows: (s.rows ?? []).map((r) => ({
        rowKey: r.row_key,
        entryId: r.entry_id,
        name: r.name,
        wordUses: Number(r.word_uses) || 0,
        goodUse: r.good_use ?? null,
        toImprove: r.to_improve ?? null,
        added: r.added === true,
      })),
    };
  }

  async grammarWordSave(number: number, w: { word: string; meaning: string | null; example: string | null }): Promise<void> {
    await call(this.db, "member_grammarian_word_save", { p_meeting_number: number, p_word: w.word, p_meaning: w.meaning, p_example: w.example });
  }

  async grammarBump(number: number, rowKey: string, delta: 1 | -1): Promise<number> {
    return Number(await call<number>(this.db, "member_grammarian_bump", { p_meeting_number: number, p_row_key: rowKey, p_delta: delta }));
  }

  grammarSave(number: number, rowKey: string, n: { goodUse: string | null; toImprove: string | null }): Promise<string> {
    return call<string>(this.db, "member_grammarian_save", { p_meeting_number: number, p_row_key: rowKey, p_good_use: n.goodUse, p_to_improve: n.toImprove });
  }

  grammarAdd(number: number, name: string): Promise<string> {
    return call<string>(this.db, "member_grammarian_add", { p_meeting_number: number, p_name: name });
  }

  async grammarRemove(entryId: string): Promise<void> {
    await call(this.db, "member_grammarian_remove", { p_entry_id: entryId });
  }

  async myGrammarNotes(): Promise<MyGrammarNotes> {
    type Json = { meeting_number: number; title: string; starts_at: string; word: string | null; word_uses: number; good_use: string | null; to_improve: string | null };
    const rows = await call<Json[] | null>(this.db, "member_my_grammar_notes");
    return (rows ?? []).map((m) => ({
      meetingNumber: m.meeting_number,
      title: m.title,
      startsAt: iso(m.starts_at),
      word: m.word ?? null,
      wordUses: Number(m.word_uses) || 0,
      goodUse: m.good_use ?? null,
      toImprove: m.to_improve ?? null,
    }));
  }
}
