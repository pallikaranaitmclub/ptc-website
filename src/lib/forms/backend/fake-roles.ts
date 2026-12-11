import type { FakeMeetingRoleRow, FakePersonRow, FakeState, FakeT360MeetingRow, FakeT360SyncRunRow } from "./fake";

/**
 * Role board rows the fake database starts with (tests and local runs only;
 * invented names). Meeting #104 of the content seed (Sunday 6 Dec 2026) has a
 * T360 meeting with open roles, a booked role showing a consenting member's
 * site name, booked roles that show only "Booked", and Table Topics speaker
 * slots, one open (hidden) and one booked (under Other roles). A T360 meeting
 * on 16 Nov 2025 matches the browser tests' past recap meeting (#65), which
 * must show no board. No imports with "@/": the browser tests read this file.
 */

const id = (n: number) => `7b0a2d00-0000-4000-8000-${String(n).padStart(12, "0")}`;

export const ROLE_BOARD_SEED = {
  meetingNumber: 104,
  meetingDate: "2026-12-06",
  /** The India date of the browser tests' past recap meeting (#65 in e2e/club-seed.ts). */
  pastMeetingDate: "2025-11-16",
  agendaUrl: "https://app.t360.in/weblogin/pallikaranai-toastmasters-club/agenda/2104/7c0d5a1e-3b2f-4c6d-9e8f-0a1b2c3d4e5f",
  /** Linked to Toastmaster of the Day, profile consent on: the board shows this name. */
  shown: { id: id(1), name: "Kavin Roles Test" },
  /** Linked to Prepared Speaker 1, profile consent off: the board shows "Booked". */
  hidden: { id: id(2), name: "Meera Roles Test" },
  /** Names as T360 has them: admin-only, never on a public page. */
  t360Names: ["K Roles T360 Test", "Meera T360 Test", "Nithya T360 Test", "Ravi T360 Test", "Selvan T360 Test", "Tara T360 Test"],
  /** The newest good sync run: 8:00 AM on Wednesday 2 Dec 2026 in India. A refused run after it does not count. */
  lastGoodSync: "2026-12-02T02:30:00.000Z",
} as const;

const T360_MEETING = id(100);
const T360_PAST_MEETING = id(101);

function person(p: { id: string; name: string }, consent: boolean): FakePersonRow {
  return {
    id: p.id,
    full_name: p.name,
    bio: null,
    photo_path: null,
    phone: null,
    email: null,
    consent_profile: consent,
    consent_photo: false,
    consent_phone: false,
    consent_email: false,
    kind: "member",
  };
}

function role(n: number, role_name: string, classification: string | null, t360_name: string | null, person_id: string | null = null, meeting = T360_MEETING): FakeMeetingRoleRow {
  return {
    id: id(200 + n),
    t360_role_id: id(300 + n),
    t360_meeting_id: meeting,
    role_name,
    classification,
    status: t360_name === null ? "open" : "booked",
    t360_name,
    person_id,
  };
}

export function roleBoardSeedState(): Pick<FakeState, "people" | "t360_meetings" | "meeting_roles" | "t360_sync_runs"> {
  const S = ROLE_BOARD_SEED;
  const [shownT360, hiddenT360, nithya, ravi, selvan, tara] = S.t360Names;
  const meetings: FakeT360MeetingRow[] = [
    { t360_meeting_id: T360_MEETING, meeting_date: S.meetingDate, t360_number: 2104, start_time: "16:00:00", end_time: "18:00:00", agenda_url: S.agendaUrl },
    { t360_meeting_id: T360_PAST_MEETING, meeting_date: S.pastMeetingDate, t360_number: 2065, start_time: "16:00:00", end_time: "18:00:00", agenda_url: S.agendaUrl },
  ];
  const roles: FakeMeetingRoleRow[] = [
    role(1, "Toastmaster of the Day", "Key roles", shownT360, S.shown.id),
    role(2, "General Evaluator", "Key roles", null),
    role(3, "Table Topics Master", "Key roles", nithya),
    role(4, "Prepared Speaker 1", "Speakers", hiddenT360, S.hidden.id),
    role(5, "Prepared Speaker 2", "Speakers", null),
    role(6, "Evaluator 1", "Evaluators", null),
    role(7, "Evaluator 2", "Evaluators", selvan),
    role(8, "Timer", "Tag roles", null),
    role(9, "Ah Counter", "Tag roles", ravi),
    role(10, "Grammarian", "Tag roles", null),
    role(11, "Table Topics Speaker 1", "Table Topics", tara),
    role(12, "Table Topics Speaker 2", "Table Topics", null),
    role(13, "Toastmaster of the Day", "Key roles", shownT360, S.shown.id, T360_PAST_MEETING),
    role(14, "Timer", "Tag roles", null, null, T360_PAST_MEETING),
  ];
  const runs: FakeT360SyncRunRow[] = [
    { id: 1, ran_at: "2026-12-01T14:30:00.000Z", outcome: "ok", meetings: 2, roles: 14, error_code: null },
    { id: 2, ran_at: S.lastGoodSync, outcome: "ok", meetings: 2, roles: 14, error_code: null },
    { id: 3, ran_at: "2026-12-02T05:00:00.000Z", outcome: "refused", meetings: 0, roles: 0, error_code: "bad_agenda_url" },
  ];
  return { people: [person(S.shown, true), person(S.hidden, false)], t360_meetings: meetings, meeting_roles: roles, t360_sync_runs: runs };
}
