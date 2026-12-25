import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { FakePersonRow, FakeState } from "../src/lib/forms/backend/fake";
import { FAKE_ADMIN, FAKE_BOOKING_MEMBER, FAKE_HELPER, FAKE_MEMBER, FAKE_PROFILE_MEMBER } from "../src/lib/admin/fake-users";

/**
 * Meeting-day tools (port 3106, fake sign-in, its own store, clock fixed at
 * T_BEFORE: 11:00 AM India time on Wednesday 2 Dec 2026). Meeting #130 is
 * that day at 10:00 AM, booked on the website: the TMOD is
 * FAKE_PROFILE_MEMBER's person, the Timer FAKE_MEMBER's, the Ah-Counter
 * FAKE_HELPER's (also the Grammarian, word "Immerse" on the booking),
 * Prepared Speaker 1 FAKE_BOOKING_MEMBER's. One guest
 * registered for that day. Invented names only.
 */
export const DAY_PORT = 3106;
export const DAY_URL = `http://localhost:${DAY_PORT}`;
export const DAY_SEED_FILE = join(process.cwd(), ".fake-backend", "meeting-day-seed.json");

const id = (n: number) => `da7eda7e-0000-4000-8000-${String(n).padStart(12, "0")}`;

export const SEED_DAY = {
  meetingId: id(1),
  number: 130,
  code: "da7eda7eda7eda7e",
  tmod: { personId: id(11), name: "Mala Tmoddaytest" },
  timer: { personId: id(12), name: "Tilak Timerdaytest" },
  ah: { personId: id(13), name: "Anbu Ahdaytest" },
  speaker: { personId: id(14), name: "Selvi Speakerdaytest" },
  evaluator: { personId: id(15), name: "Eswar Evaldaytest" },
  /** A member who never took a role (role report). */
  idle: { personId: id(17), name: "Ila Idledaytest" },
  topicsGuest: "Topics Walkindaytest",
  registered: { id: id(21), name: "Priya Registereddaytest", phone: "+91 98765 43001" },
  /** Recaps and history: meeting #129, the Sunday before, already over. */
  past: {
    meetingId: id(2),
    number: 129,
    code: "da7eda7eda7e0129",
    speechTitle: "Rivers I Have Crossed",
    path: "Presentation Mastery",
    guestEvaluator: "Gita Recapguestdaytest",
    grammarian: { personId: id(16), name: "Kumar Consentdaytest" },
    word: "Resilient",
  },
} as const;

const person = (pid: string, full_name: string, auth_user_id: string | null = null, consent_profile = false): FakePersonRow => ({
  id: pid, full_name, bio: null, photo_path: null, phone: null, email: null,
  consent_profile, consent_photo: false, consent_phone: false, consent_email: false, kind: "member", auth_user_id,
});

export function meetingDaySeedState(): Partial<FakeState> {
  const slot = (n: number, role_name: string, person_id: string | null, guest_name: string | null = null, word: string | null = null) => ({ id: id(100 + n), meeting_id: SEED_DAY.meetingId, role_name, person_id, guest_name, word });
  const past = SEED_DAY.past;
  const pastSlot = (n: number, role_name: string, person_id: string | null, guest_name: string | null = null, extra: Record<string, unknown> = {}) => ({
    id: id(200 + n), meeting_id: past.meetingId, role_name, person_id, guest_name, ...extra,
  });
  return {
    admin_users: [{ user_id: FAKE_ADMIN.id, added_by: null, created_at: "2026-11-01T00:00:00.000Z" }],
    people: [
      person(SEED_DAY.tmod.personId, SEED_DAY.tmod.name, FAKE_PROFILE_MEMBER.id),
      person(SEED_DAY.timer.personId, SEED_DAY.timer.name, FAKE_MEMBER.id),
      person(SEED_DAY.ah.personId, SEED_DAY.ah.name, FAKE_HELPER.id),
      person(SEED_DAY.speaker.personId, SEED_DAY.speaker.name, FAKE_BOOKING_MEMBER.id),
      person(SEED_DAY.evaluator.personId, SEED_DAY.evaluator.name),
      person(SEED_DAY.past.grammarian.personId, SEED_DAY.past.grammarian.name, null, true),
      person(SEED_DAY.idle.personId, SEED_DAY.idle.name),
    ],
    meetings: [
      { id: SEED_DAY.meetingId, number: SEED_DAY.number, title: `Meeting #${SEED_DAY.number}`, theme: null, starts_at: "2026-12-02T04:30:00.000Z", ends_at: "2026-12-02T06:30:00.000Z", status: "published", kind: "regular", venue_override: null, agenda: [], recap: null, role_booking: "site" },
      { id: past.meetingId, number: past.number, title: `Meeting #${past.number}`, theme: "Crossings", starts_at: "2026-11-29T10:30:00.000Z", ends_at: "2026-11-29T12:30:00.000Z", status: "published", kind: "regular", venue_override: null, agenda: [], recap: null, role_booking: "site" },
    ],
    meeting_rooms: [
      { meeting_id: SEED_DAY.meetingId, code: SEED_DAY.code, voting_status: "not_open", voting_opened_at: null, voting_closed_at: null },
      { meeting_id: past.meetingId, code: past.code, voting_status: "closed", voting_opened_at: "2026-11-29T11:30:00.000Z", voting_closed_at: "2026-11-29T12:00:00.000Z" },
    ],
    meeting_role_slots: [
      slot(1, "Toastmaster of the Day", SEED_DAY.tmod.personId),
      slot(2, "Prepared Speaker 1", SEED_DAY.speaker.personId),
      slot(3, "Evaluator 1", SEED_DAY.evaluator.personId),
      slot(4, "Table Topics Speaker 1", null, SEED_DAY.topicsGuest),
      slot(5, "Timer", SEED_DAY.timer.personId),
      slot(6, "Ah Counter", SEED_DAY.ah.personId),
      slot(7, "Grammarian", SEED_DAY.ah.personId, null, "Immerse"),
      pastSlot(1, "Toastmaster of the Day", SEED_DAY.tmod.personId),
      pastSlot(2, "Prepared Speaker 1", SEED_DAY.speaker.personId, null, { speech_title: past.speechTitle, pathways_path: past.path, pathways_level: 2 }),
      pastSlot(3, "Evaluator 1", null, past.guestEvaluator),
      pastSlot(4, "Grammarian", past.grammarian.personId, null, { word: past.word }),
    ],
    vote_winners: [
      { id: id(301), meeting_id: past.meetingId, category: "best_speaker", candidate_name: SEED_DAY.speaker.name, person_id: SEED_DAY.speaker.personId },
      { id: id(302), meeting_id: past.meetingId, category: "best_evaluator", candidate_name: past.guestEvaluator, person_id: null },
    ],
    meeting_attendance: [
      { id: id(401), meeting_id: past.meetingId, person_id: SEED_DAY.speaker.personId, checked_in_at: "2026-11-29T10:20:00.000Z", how: "self" },
      { id: id(402), meeting_id: past.meetingId, person_id: SEED_DAY.tmod.personId, checked_in_at: "2026-11-29T10:21:00.000Z", how: "self" },
    ],
    guest_registrations: [
      {
        id: SEED_DAY.registered.id, full_name: SEED_DAY.registered.name, phone: SEED_DAY.registered.phone, email: null, visit_date: "2026-12-02", heard_from: null,
        consent_at: "2026-11-28T05:00:00.000Z", alert_status: "sent", created_at: "2026-11-28T05:00:00.000Z", stage: "registered",
      },
    ],
  };
}

export function writeMeetingDaySeed(file = DAY_SEED_FILE): string {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify(meetingDaySeedState(), null, 2));
  return file;
}
