import type { FakeMeetingRow, FakeState } from "@/lib/forms/backend/fake";
import { indiaDate } from "@/lib/forms/visit-dates";
import { VOTE_CATEGORIES } from "@/lib/feedback/types";
import { meetingDayKind } from "@/lib/meeting-day/fake";

/**
 * The recap and history functions on the fake store, for tests and local
 * runs only. They copy 20261224090000_recap_history.sql (and
 * 20261226100000_t360_speech_details.sql) and return the same
 * jsonb shape, which src/lib/recap/parse.ts then reads like the real one.
 */

const KIND_ORDER = ["tmod", "ice_breaker", "speech", "educational", "evaluator", "general_evaluator", "table_topics", "grammarian", "timer", "ah_counter"];
const kindOrder = (k: string | null) => (k === null ? 99 : KIND_ORDER.includes(k) ? KIND_ORDER.indexOf(k) + 1 : 99);
const byText = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/** As private.meeting_ended. */
export function meetingEnded(m: Pick<FakeMeetingRow, "starts_at" | "ends_at">, now: Date): boolean {
  const end = m.ends_at ? Date.parse(m.ends_at) : Date.parse(m.starts_at) + 2 * 3_600_000;
  return end <= now.getTime();
}

/** As private.meeting_t360_id. */
function t360Of(s: FakeState, meeting: FakeMeetingRow): string | null {
  const date = indiaDate(new Date(meeting.starts_at));
  const same = s.t360_meetings.filter((t) => t.meeting_date === date);
  const other = s.meetings.some((m) => m.id !== meeting.id && m.status === "published" && indiaDate(new Date(m.starts_at)) === date);
  return same.length === 1 && !other ? same[0].t360_meeting_id : null;
}

type Held = {
  role_name: string;
  kind: string | null;
  person_id: string | null;
  holder_name: string | null;
  is_guest: boolean;
  speech_title: string | null;
  pathways_path: string | null;
  pathways_level: number | null;
  project: string | null;
  word: string | null;
};

/** As private.recap_roles. */
function heldRoles(s: FakeState, m: FakeMeetingRow): Held[] {
  const person = (id: string | null) => (id ? s.people.find((p) => p.id === id) : undefined);
  const rows: Held[] =
    (m.role_booking ?? "t360") === "site"
      ? s.meeting_role_slots
          .filter((x) => x.meeting_id === m.id && (x.person_id !== null || x.guest_name !== null))
          .map((x) => ({
            role_name: x.role_name,
            kind: meetingDayKind(x.role_name),
            person_id: x.person_id,
            holder_name: person(x.person_id)?.full_name ?? x.guest_name,
            is_guest: x.person_id === null,
            speech_title: x.speech_title ?? null,
            pathways_path: x.pathways_path ?? null,
            pathways_level: x.pathways_level ?? null,
            project: x.project ?? null,
            word: x.word ?? null,
          }))
      : s.meeting_roles
          .filter((x) => x.t360_meeting_id === t360Of(s, m) && x.status === "booked")
          .map((x) => ({
            role_name: x.role_name,
            kind: meetingDayKind(x.role_name),
            person_id: x.person_id,
            holder_name: person(x.person_id)?.full_name ?? x.t360_name,
            is_guest: false,
            speech_title: x.speech_title ?? null,
            pathways_path: x.pathways_path ?? null,
            pathways_level: x.pathways_level ?? null,
            project: x.project ?? null,
            word: null,
          }));
  return rows.sort((a, b) => kindOrder(a.kind) - kindOrder(b.kind) || byText(a.role_name.toLowerCase(), b.role_name.toLowerCase()) || byText(a.holder_name ?? "", b.holder_name ?? ""));
}

/** As private.recap_public_name. */
function publicName(s: FakeState, personId: string | null, isGuest: boolean): string | null {
  if (personId !== null) return s.people.find((p) => p.id === personId && p.consent_profile)?.full_name ?? null;
  return isGuest ? "Guest" : null;
}

/** As private.meeting_recap. */
export function fakeMeetingRecap(s: FakeState, m: FakeMeetingRow, full: boolean, now: Date): Record<string, unknown> {
  const held = heldRoles(s, m);
  return {
    number: m.number,
    title: m.title,
    theme: m.theme,
    starts_at: m.starts_at,
    ends_at: m.ends_at,
    ended: meetingEnded(m, now),
    roles: held.map((r) => ({
      role_name: r.role_name,
      kind: r.kind,
      display_name: publicName(s, r.person_id, r.is_guest),
      speech_title: r.speech_title,
      ...(full ? { name: r.holder_name, pathways_path: r.pathways_path, pathways_level: r.pathways_level, project: r.project } : {}),
    })),
    winners: s.vote_winners
      .filter((w) => w.meeting_id === m.id)
      .sort((a, b) => VOTE_CATEGORIES.indexOf(a.category) - VOTE_CATEGORIES.indexOf(b.category))
      .map((w) => ({ category: w.category, display_name: publicName(s, w.person_id, false), ...(full ? { name: w.candidate_name } : {}) })),
    attendance: {
      members: s.meeting_attendance.filter((a) => a.meeting_id === m.id).length,
      guests: s.meeting_guest_checkins.filter((g) => g.meeting_id === m.id).length,
    },
    word: (s.grammarian_words ?? []).find((w) => w.meeting_id === m.id)?.word ?? held.find((r) => r.kind === "grammarian" && r.word?.trim())?.word ?? null,
  };
}

/** As public_meeting_recap: an ended published meeting, else null. */
export function fakePublicMeetingRecap(s: FakeState, number: number, now: Date): Record<string, unknown> | null {
  const m = s.meetings.find((x) => x.number === number && x.status === "published");
  return m && meetingEnded(m, now) ? fakeMeetingRecap(s, m, false, now) : null;
}

/** As private.person_history. */
export function fakePersonHistory(s: FakeState, personId: string, now: Date): Record<string, unknown> {
  const today = indiaDate(now);
  const dateOf = (m: FakeMeetingRow) => indiaDate(new Date(m.starts_at));
  const published = s.meetings.filter((m) => m.status === "published");
  type Row = { meeting_number: number | null; meeting_date: string; title: string | null; role_name: string; kind: string | null; speech_title: string | null; pathways_path: string | null; pathways_level: number | null; project: string | null };
  const roles: Row[] = [];
  for (const sl of s.meeting_role_slots.filter((x) => x.person_id === personId)) {
    const m = published.find((x) => x.id === sl.meeting_id && x.role_booking === "site");
    if (!m || dateOf(m) > today) continue;
    roles.push({
      meeting_number: m.number,
      meeting_date: dateOf(m),
      title: m.title,
      role_name: sl.role_name,
      kind: meetingDayKind(sl.role_name),
      speech_title: sl.speech_title ?? null,
      pathways_path: sl.pathways_path ?? null,
      pathways_level: sl.pathways_level ?? null,
      project: sl.project ?? null,
    });
  }
  for (const r of s.meeting_roles.filter((x) => x.person_id === personId && x.status === "booked")) {
    const t = s.t360_meetings.find((x) => x.t360_meeting_id === r.t360_meeting_id);
    if (!t || t.meeting_date > today) continue;
    const onDate = published.filter((m) => dateOf(m) === t.meeting_date).sort((a, b) => a.number - b.number);
    if (onDate.some((m) => m.role_booking === "site")) continue;
    roles.push({
      meeting_number: onDate[0]?.number ?? t.t360_number,
      meeting_date: t.meeting_date,
      title: onDate[0]?.title ?? null,
      role_name: r.role_name,
      kind: meetingDayKind(r.role_name),
      speech_title: r.speech_title ?? null,
      pathways_path: r.pathways_path ?? null,
      pathways_level: r.pathways_level ?? null,
      project: r.project ?? null,
    });
  }
  roles.sort(
    (a, b) =>
      byText(b.meeting_date, a.meeting_date) ||
      (b.meeting_number ?? -1) - (a.meeting_number ?? -1) ||
      kindOrder(a.kind) - kindOrder(b.kind) ||
      byText(a.role_name, b.role_name),
  );
  const meetingOf = (id: string) => published.find((m) => m.id === id);
  const newest = (a: FakeMeetingRow, b: FakeMeetingRow) => byText(b.starts_at, a.starts_at);
  return {
    roles,
    attendance: s.meeting_attendance
      .filter((a) => a.person_id === personId && meetingOf(a.meeting_id))
      .map((a) => ({ a, m: meetingOf(a.meeting_id)! }))
      .sort((x, y) => newest(x.m, y.m))
      .map(({ a, m }) => ({ meeting_number: m.number, meeting_date: dateOf(m), checked_in_at: a.checked_in_at })),
    wins: s.vote_winners
      .filter((w) => w.person_id === personId && meetingOf(w.meeting_id))
      .map((w) => ({ w, m: meetingOf(w.meeting_id)! }))
      .sort((x, y) => newest(x.m, y.m) || VOTE_CATEGORIES.indexOf(x.w.category) - VOTE_CATEGORIES.indexOf(y.w.category))
      .map(({ w, m }) => ({ meeting_number: m.number, meeting_date: dateOf(m), category: w.category })),
    awards: s.awards
      .filter((a) => a.person_id === personId && a.published)
      .sort((a, b) => byText(b.awarded_on, a.awarded_on) || byText(a.title, b.title))
      .map((a) => ({ title: a.title, category: a.category, awarded_on: a.awarded_on, meeting_number: a.meeting_id ? (meetingOf(a.meeting_id)?.number ?? null) : null })),
  };
}

/** `today` minus whole months, as Postgres does it: a day the month lacks becomes its last day. */
function monthsBefore(ymd: string, months: number): string {
  const [y, m, d] = ymd.split("-").map(Number);
  const last = new Date(Date.UTC(y, m - months, 0)).getUTCDate();
  return new Date(Date.UTC(y, m - 1 - months, Math.min(d, last))).toISOString().slice(0, 10);
}

/** As public.admin_role_report (20261226090000_role_report.sql), without its admin check. */
export function fakeRoleReport(s: FakeState, now: Date): Record<string, unknown> {
  const today = indiaDate(now);
  const three = monthsBefore(today, 3);
  const six = monthsBefore(today, 6);
  const inSix = (date: string) => date >= six && date <= today;
  const dateOf = (m: FakeMeetingRow) => indiaDate(new Date(m.starts_at));
  const published = s.meetings.filter((m) => m.status === "published");
  const siteDates = new Set(published.filter((m) => m.role_booking === "site").map(dateOf));
  const booked = s.meeting_roles.filter((r) => r.status === "booked").flatMap((r) => {
    const t = s.t360_meetings.find((x) => x.t360_meeting_id === r.t360_meeting_id);
    return t ? [{ ...r, date: t.meeting_date }] : [];
  });
  return {
    today,
    three_from: three,
    six_from: six,
    members: s.people
      .filter((p) => (p.kind ?? "member") === "member")
      .map((p) => {
        const roles = fakePersonHistory(s, p.id, now).roles as { meeting_date: string; kind: string | null }[];
        return {
          id: p.id,
          name: p.full_name,
          last_role_on: roles[0]?.meeting_date ?? null,
          roles: roles.filter((r) => r.meeting_date >= six).map((r) => ({ meeting_date: r.meeting_date, kind: r.kind })),
        };
      }),
    meetings: published
      .filter((m) => inSix(dateOf(m)))
      .map((m) => ({
        number: m.number,
        meeting_date: dateOf(m),
        has_roles:
          m.role_booking === "site"
            ? s.meeting_role_slots.some((x) => x.meeting_id === m.id && (x.person_id !== null || x.guest_name !== null))
            : booked.some((r) => r.date === dateOf(m)),
      })),
    unlinked: booked
      .filter((r) => r.person_id === null && inSix(r.date) && !siteDates.has(r.date))
      .map((r) => ({ t360_name: r.t360_name, meeting_date: r.date })),
  };
}
