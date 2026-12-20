import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { FakePersonRow, FakeState } from "../src/lib/forms/backend/fake";
import { FAKE_ADMIN, FAKE_BOOKING_MEMBER, FAKE_PROFILE_MEMBER } from "../src/lib/admin/fake-users";

/**
 * Meeting feedback and voting (port 3105, fake sign-in, its own store, clock
 * fixed at T_BEFORE: 11:00 AM India time on Wednesday 2 Dec 2026). Meeting
 * #120 is that day at 10:00 AM, booked on the website: the TMOD is
 * FAKE_PROFILE_MEMBER's person, Prepared Speaker 1 is FAKE_BOOKING_MEMBER's
 * person. Meeting #119 (15 Nov) is past its 7 days, so its link is not
 * active. Invented names only.
 */
export const FEEDBACK_PORT = 3105;
export const FEEDBACK_URL = `http://localhost:${FEEDBACK_PORT}`;
export const FEEDBACK_SEED_FILE = join(process.cwd(), ".fake-backend", "feedback-seed.json");

const id = (n: number) => `fb5eed00-0000-4000-8000-${String(n).padStart(12, "0")}`;

export const SEED_ROOM = {
  meetingId: id(1),
  number: 120,
  code: "e2ef00d5e2ef00d5",
  expiredCode: "0ff1ce000ff1ce00",
  tmod: { personId: id(11), name: "Tara Tmodtest" },
  speaker: { personId: id(12), name: "Siva Speakertest" },
  speaker2: { personId: id(13), name: "Vani Speakertest" },
  evaluator: { personId: id(14), name: "Elan Evaluatortest" },
  topicsGuest: "Topics Guest Roomtest",
  timerGuest: "Timer Guest Roomtest",
  /** A past meeting (20 Nov) with one rating and one slip already in, for the admin Feedback screen. */
  past: { meetingId: id(3), number: 118, slipText: "Seeded slip: warm and clear.", ratingEnjoyed: "Seeded rating: lively table topics." },
} as const;

const person = (pid: string, full_name: string, auth_user_id: string | null = null): FakePersonRow => ({
  id: pid, full_name, bio: null, photo_path: null, phone: null, email: null,
  consent_profile: false, consent_photo: false, consent_phone: false, consent_email: false, kind: "member", auth_user_id,
});

export function feedbackSeedState(): Partial<FakeState> {
  const slot = (n: number, role_name: string, person_id: string | null, guest_name: string | null = null) => ({ id: id(100 + n), meeting_id: SEED_ROOM.meetingId, role_name, person_id, guest_name });
  return {
    admin_users: [{ user_id: FAKE_ADMIN.id, added_by: null, created_at: "2026-11-01T00:00:00.000Z" }],
    people: [
      person(SEED_ROOM.tmod.personId, SEED_ROOM.tmod.name, FAKE_PROFILE_MEMBER.id),
      person(SEED_ROOM.speaker.personId, SEED_ROOM.speaker.name, FAKE_BOOKING_MEMBER.id),
      person(SEED_ROOM.speaker2.personId, SEED_ROOM.speaker2.name),
      person(SEED_ROOM.evaluator.personId, SEED_ROOM.evaluator.name),
    ],
    meetings: [
      { id: SEED_ROOM.meetingId, number: SEED_ROOM.number, title: `Meeting #${SEED_ROOM.number}`, theme: null, starts_at: "2026-12-02T04:30:00.000Z", ends_at: "2026-12-02T06:30:00.000Z", status: "published", kind: "regular", venue_override: null, agenda: [], recap: null, role_booking: "site" },
      { id: id(2), number: 119, title: "Meeting #119", theme: null, starts_at: "2026-11-15T10:15:00.000Z", ends_at: null, status: "published", kind: "regular", venue_override: null, agenda: [], recap: null, role_booking: "site" },
      { id: SEED_ROOM.past.meetingId, number: SEED_ROOM.past.number, title: `Meeting #${SEED_ROOM.past.number}`, theme: null, starts_at: "2026-11-20T04:30:00.000Z", ends_at: null, status: "published", kind: "regular", venue_override: null, agenda: [], recap: null, role_booking: "site" },
    ],
    feedback_slips: [
      { id: id(201), meeting_id: SEED_ROOM.past.meetingId, speaker_person_id: SEED_ROOM.speaker2.personId, went_well: SEED_ROOM.past.slipText, try_next: null, writer_name: null, created_at: "2026-11-20T06:00:00.000Z" },
    ],
    meeting_ratings: [
      { id: id(202), meeting_id: SEED_ROOM.past.meetingId, stars: 4, enjoyed: SEED_ROOM.past.ratingEnjoyed, improve: null, come_again: "yes", name: null, is_member: false, created_at: "2026-11-20T06:00:00.000Z", updated_at: "2026-11-20T06:00:00.000Z" },
    ],
    meeting_rooms: [
      { meeting_id: SEED_ROOM.meetingId, code: SEED_ROOM.code, voting_status: "not_open", voting_opened_at: null, voting_closed_at: null },
      { meeting_id: id(2), code: SEED_ROOM.expiredCode, voting_status: "closed", voting_opened_at: null, voting_closed_at: null },
      { meeting_id: SEED_ROOM.past.meetingId, code: "5eed5eed5eed5eed", voting_status: "not_open", voting_opened_at: null, voting_closed_at: null },
    ],
    meeting_role_slots: [
      slot(1, "Toastmaster of the Day", SEED_ROOM.tmod.personId),
      slot(2, "Prepared Speaker 1", SEED_ROOM.speaker.personId),
      slot(3, "Prepared Speaker 2", SEED_ROOM.speaker2.personId),
      slot(4, "Evaluator 1", SEED_ROOM.evaluator.personId),
      slot(5, "Table Topics Speaker 1", null, SEED_ROOM.topicsGuest),
      slot(6, "Timer", null, SEED_ROOM.timerGuest),
    ],
  };
}

export function writeFeedbackSeed(file = FEEDBACK_SEED_FILE): string {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify(feedbackSeedState(), null, 2));
  return file;
}
