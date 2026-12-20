import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { FakePersonRow, FakeSiteVisitRow, FakeState } from "../src/lib/forms/backend/fake";
import type { RoleBoardFakeTables } from "../src/lib/admin/fake-data";
import { FAKE_BOOKING_MEMBER, FAKE_PROFILE_MEMBER } from "../src/lib/admin/fake-users";
import { makePng } from "./image-fixtures";

/**
 * Rows for the admin test server (port 3104, fake sign-in, clock fixed at
 * T_BEFORE). Invented names and fake numbers only.
 */
export const ADMIN_PORT = 3104;
export const ADMIN_URL = `http://localhost:${ADMIN_PORT}`;
export const ADMIN_SEED_FILE = join(process.cwd(), ".fake-backend", "admin-seed.json");

const id = (n: number) => `ad5eed00-0000-4000-8000-${String(n).padStart(12, "0")}`;

export const SEED_GUESTS = [
  { name: "Older Guest Test", phone: "90000 00011", created: "2026-11-28T06:00:00.000Z", visit: "2026-12-06", heard: "A friend" },
  { name: "Newer Guest Test", phone: "+91 90000 00012", created: "2026-12-01T06:00:00.000Z", visit: "2026-12-13", heard: null },
  // invited by SEED_BOOKING's member (guest invites), registered earliest so the list order above stays
  { name: "Invited Guest Test", phone: "90000 00013", created: "2026-11-25T06:00:00.000Z", visit: "2026-11-29", heard: "A member", email: "invited.guest@example.com", invited: true },
] as const;

/** Guest invites: the booking member's invite code and the invited guest's stop-link token (both invented). */
export const SEED_INVITE = { code: "5eedb00c5eedb00c", guestStopToken: "9e57".repeat(16) } as const;
export const SEED_MESSAGE = { name: "Message Sender Test", email: "sender.test@example.com", text: "Do guests need to pay to visit?" };
export const SEED_WISHES = {
  toApprove: { name: "Approve Me Test", message: "Congratulations on reaching this milestone." },
  toReject: { name: "Reject Me Test", message: "Buy cheap watches at example dot com." },
  toUndo: { name: "Undo Me Test", message: "Many happy returns to the club." },
};
export const SEED_PERSON = { name: "Private Person Test", phone: "+91 90000 00033" };
/** Wave 2: a person who agreed to be shown, a past meeting, and one row of each club table (for the edit screens). */
export const SEED_SHOWN = { id: id(41), name: "Shown Admin Test" };
export const SEED_PAST_MEETING = { id: id(50), number: 103 };
export const SEED_CLUB_IDS = { award: id(51), milestone: id(52), faq: id(53), testimonial: id(54), officer: id(55) };
/**
 * Leaders' messages, officer notes and the President's photo: a person who
 * agreed to be shown and to their photo (a generated picture in public-media),
 * not yet an officer; and a public person who is the Secretary, for the note.
 */
export const SEED_PHOTO_PERSON = { id: id(60), name: "President Photo Test", file: "people/president-photo-test.png" };
export const SEED_NOTE_OFFICER = { personId: id(61), name: "Note Officer Test", officerId: id(62) };
/** Person photo upload (spec "PTC person photo upload"): a person with every switch off, Sergeant at Arms of 2026-27, no photo yet. */
export const SEED_PORTRAIT = { id: id(80), name: "Portrait Upload Test", officerId: id(81) };

/**
 * Role board (spec "PTC role board", AC8, AC9, AC11): T360's copy of Meeting
 * #104 (Sun 6 Dec, in the content seed) with one booked role linked to a
 * person by their Name in T360, one booked role not linked, two open main
 * roles and an open extra; a T360 meeting on Sun 3 Jan 2027 with no site
 * meeting; and sync runs whose last success was the evening before the fixed
 * clock (so the 8:00 AM run is more than an hour late). A second person has
 * no Name in T360 yet, for the person form test. Invented names only.
 */
export const SEED_T360 = {
  meetingId: "7360e2e0-0000-4000-8000-000000000104",
  siteMeetingId: "00000000-0000-4000-8000-000000000104",
  orphanId: "7360e2e0-0000-4000-8000-000000000999",
  orphanDate: "2027-01-03",
  agendaUrl: "https://app.t360.in/weblogin/pallikaranai-toastmasters-club/agenda/104/7360e2e0-0000-4000-8000-000000000104",
  linked: { personId: id(70), name: "Role Board Person Test", t360Name: "Rb Linked T360 Test" },
  unlinkedT360Name: "Rb Unlinked T360 Test",
  namePerson: { id: id(71), name: "T360 Name Person Test" },
  lastOkAt: "2026-12-01T14:31:00.000Z",
} as const;

/**
 * Member login (spec "Member login", slice 1): an invented member whose login
 * (FAKE_PROFILE_MEMBER) is linked to their people row, not shown on the
 * website yet, with a published award so /wall-of-fame shows them once they
 * turn on "Show my profile".
 */
export const SEED_MEMBER = {
  personId: id(96),
  name: "Nila Membertest",
  phone: "+91 90000 00080",
  email: "nila.membertest@example.com",
  awardId: id(97),
  award: "Member Login Award Test",
} as const;

/** The weekly emails' stop link for SEED_MEMBER (private.email_tokens): an invented token. */
export const SEED_STOP_TOKEN = "5eed".repeat(16);

/**
 * Role booking on the website (slice 1): Meeting #98 (a low number, so the
 * next number the admin form suggests stays 105), published and switched
 * to "Book on website", far after the fixed clock. Toastmaster of the Day is
 * booked by a person who shows on the website, Evaluator 1 by one who does
 * not (the board says "Booked"), Grammarian by a guest; three roles are open.
 * The booking member (FAKE_BOOKING_MEMBER) is linked and holds no role yet.
 */
export const SEED_BOOKING = {
  meetingId: id(90),
  number: 98,
  startsAt: "2027-01-10T10:30:00.000Z",
  member: { personId: id(91), name: "Bala Bookingtest", email: FAKE_BOOKING_MEMBER.email },
  hidden: { personId: id(92), name: "Hidden Holder Test" },
  slot: (n: number) => `5e7e2e00-0000-4000-8000-${String(n).padStart(12, "0")}`,
} as const;

/**
 * Meeting agenda from booked roles: Meeting #97 (a low number, like #98),
 * booked on the website, starting 3:45 PM India time on Sunday 17 Jan 2027.
 * Prepared Speaker 1 is held by a person who does not show on the website
 * (with speech details), Evaluator 1 by one who does; the Educational
 * Speaker is open, so that segment is hidden.
 */
export const SEED_AGENDA = {
  meetingId: id(95),
  number: 97,
  startsAt: "2027-01-17T10:15:00.000Z",
  speaker: { personId: id(93), name: "Hidden Speaker Agendatest" },
  evaluator: { personId: id(94), name: "Shown Evaluator Agendatest" },
  speech: { title: "The Quiet Lake Agenda", path: "Presentation Mastery", level: 2, project: "Ice Breaker" },
  slot: (n: number) => `a6e7da00-0000-4000-8000-${String(n).padStart(12, "0")}`,
} as const;

function agendaSlots() {
  const slot = (n: number, role_name: string, person_id: string | null = null) => ({ id: SEED_AGENDA.slot(n), meeting_id: SEED_AGENDA.meetingId, role_name, person_id, guest_name: null });
  return [
    slot(1, "Sergeant at Arms"),
    {
      ...slot(2, "Prepared Speaker 1", SEED_AGENDA.speaker.personId),
      speech_title: SEED_AGENDA.speech.title,
      pathways_path: SEED_AGENDA.speech.path,
      pathways_level: SEED_AGENDA.speech.level,
      project: SEED_AGENDA.speech.project,
      minutes_min: 5,
      minutes_max: 7,
    },
    slot(3, "Evaluator 1", SEED_AGENDA.evaluator.personId),
    slot(4, "Educational Speaker"),
    slot(5, "Table Topics Master"),
  ];
}

function bookingSlots() {
  const slot = (n: number, role_name: string, holder: { person_id?: string; guest_name?: string } = {}) => ({
    id: SEED_BOOKING.slot(n),
    meeting_id: SEED_BOOKING.meetingId,
    role_name,
    person_id: holder.person_id ?? null,
    guest_name: holder.guest_name ?? null,
  });
  return [
    slot(1, "Toastmaster of the Day", { person_id: SEED_T360.linked.personId }),
    slot(2, "Prepared Speaker 3"),
    slot(3, "Evaluator 1", { person_id: SEED_BOOKING.hidden.personId }),
    slot(4, "Grammarian", { guest_name: "Guest Grammarian Test" }),
    slot(5, "Timer"),
    slot(6, "Table Topics Speaker 1"),
  ];
}

const rolePerson = (personId: string, fullName: string, t360Name: string | null): FakePersonRow & { t360_name: string | null } => ({
  id: personId,
  full_name: fullName,
  bio: null,
  photo_path: null,
  phone: null,
  email: null,
  consent_profile: true,
  consent_photo: false,
  consent_phone: false,
  consent_email: false,
  kind: "member",
  t360_name: t360Name,
});

function roleBoardSeed(): RoleBoardFakeTables {
  const role = (n: number, role_name: string, status: "open" | "booked", t360_name: string | null = null, person_id: string | null = null, meeting: string = SEED_T360.meetingId) => ({
    id: `7360e2e1-0000-4000-8000-${String(n).padStart(12, "0")}`,
    t360_role_id: `7360e2e2-0000-4000-8000-${String(n).padStart(12, "0")}`,
    t360_meeting_id: meeting,
    role_name,
    classification: null,
    status,
    t360_name,
    person_id,
  });
  return {
    t360_meetings: [
      { t360_meeting_id: SEED_T360.meetingId, meeting_date: "2026-12-06", t360_number: 104, start_time: "16:00:00", end_time: "18:00:00", agenda_url: SEED_T360.agendaUrl },
      { t360_meeting_id: SEED_T360.orphanId, meeting_date: SEED_T360.orphanDate, t360_number: null, start_time: null, end_time: null, agenda_url: null },
    ],
    meeting_roles: [
      role(1, "Toastmaster of the Day", "booked", SEED_T360.linked.t360Name, SEED_T360.linked.personId),
      role(2, "Prepared Speaker 1", "booked", SEED_T360.unlinkedT360Name),
      role(3, "General Evaluator", "open"),
      role(4, "Timer", "open"),
      role(5, "Table Topics Speaker 3", "open"),
      role(6, "Timer", "open", null, null, SEED_T360.orphanId),
    ],
    t360_sync_runs: [
      { id: 1, ran_at: SEED_T360.lastOkAt, outcome: "ok", meetings: 2, roles: 6, error_code: null },
      { id: 2, ran_at: "2026-12-02T02:31:00.000Z", outcome: "refused", meetings: 0, roles: 0, error_code: "bad_agenda_url" },
    ],
  };
}

/**
 * Visitor stats rows (invented visitor codes): a WhatsApp campaign landing and a click inside the site an hour
 * before the fixed clock, a guest registration, and one old page view that only the 90-day range shows.
 */
export const SEED_VISITS = { campaign: "seed-campaign-test", oldPage: "/seed-old-page-test" };
const visitRow = (over: Partial<FakeSiteVisitRow>): FakeSiteVisitRow => ({
  occurred_at: "2026-12-02T04:30:00.000Z",
  kind: "view",
  visitor_code: "5eed".repeat(8),
  path: "/visit",
  referrer_host: null,
  source: null,
  utm_source: null,
  utm_medium: null,
  utm_campaign: null,
  device: "phone",
  country: "IN",
  ...over,
});

export function adminSeedState(): Partial<FakeState> & RoleBoardFakeTables {
  return {
    site_visits: [
      visitRow({ path: "/", source: "whatsapp", utm_source: "whatsapp", utm_medium: "social", utm_campaign: SEED_VISITS.campaign }),
      visitRow({}),
      visitRow({ kind: "guest_registration", path: null, device: null, country: null }),
      visitRow({ occurred_at: "2026-10-20T04:30:00.000Z", visitor_code: "01d0".repeat(8), path: SEED_VISITS.oldPage, source: "google", referrer_host: "www.google.com", device: "desktop", country: "AE" }),
    ],
    ...roleBoardSeed(),
    meeting_role_slots: [...bookingSlots(), ...agendaSlots()],
    email_tokens: [{ person_id: SEED_MEMBER.personId, token: SEED_STOP_TOKEN }],
    invite_codes: [{ person_id: SEED_BOOKING.member.personId, code: SEED_INVITE.code }],
    guest_email_tokens: [{ registration_id: id(3), token: SEED_INVITE.guestStopToken }],
    guest_registrations: SEED_GUESTS.map((g, i) => ({
      id: id(1 + i),
      full_name: g.name,
      phone: g.phone,
      email: "email" in g ? g.email : null,
      invited_by: "invited" in g ? SEED_BOOKING.member.personId : null,
      email_opt_in_at: "invited" in g ? g.created : null,
      visit_date: g.visit,
      heard_from: g.heard,
      consent_at: g.created,
      alert_status: "sent",
      handled: false,
      created_at: g.created,
    })),
    contact_messages: [
      {
        id: id(10),
        full_name: SEED_MESSAGE.name,
        email: SEED_MESSAGE.email,
        phone: null,
        message: SEED_MESSAGE.text,
        consent_at: "2026-12-01T07:00:00.000Z",
        alert_status: "sent",
        handled: false,
        created_at: "2026-12-01T07:00:00.000Z",
      },
    ],
    rsvps: [
      { party: 2, name: "Rsvp One Test" },
      { party: 3, name: "Rsvp Two Test" },
    ].map((r, i) => ({
      id: id(20 + i),
      // the celebration meeting from the content seed (fake-seed.ts)
      meeting_id: "00000000-0000-4000-8000-000000000100",
      full_name: r.name,
      phone: "90000 00021",
      email: null,
      attendee_type: "guest" as const,
      party_size: r.party,
      consent_at: "2026-12-01T08:00:00.000Z",
      created_at: `2026-12-01T08:0${i}:00.000Z`,
    })),
    guestbook_entries: Object.values(SEED_WISHES).map((w, i) => ({
      id: id(30 + i),
      display_name: w.name,
      message: w.message,
      relation: "Guest",
      status: "pending" as const,
      created_at: `2026-12-01T09:0${i}:00.000Z`,
    })),
    people: [
      {
        id: id(40),
        full_name: SEED_PERSON.name,
        bio: null,
        photo_path: null,
        phone: SEED_PERSON.phone,
        email: null,
        consent_profile: false,
        consent_photo: false,
        consent_phone: false,
        consent_email: false,
        kind: "member",
      },
      {
        id: SEED_SHOWN.id,
        full_name: SEED_SHOWN.name,
        bio: null,
        photo_path: null,
        phone: "+91 90000 00034",
        email: null,
        consent_profile: true,
        consent_photo: false,
        consent_phone: false,
        consent_email: false,
        kind: "member",
      },
      {
        id: SEED_PHOTO_PERSON.id,
        full_name: SEED_PHOTO_PERSON.name,
        bio: null,
        photo_path: `public-media/${SEED_PHOTO_PERSON.file}`,
        phone: null,
        email: null,
        consent_profile: true,
        consent_photo: true,
        consent_phone: false,
        consent_email: false,
        kind: "member",
      },
      {
        id: SEED_NOTE_OFFICER.personId,
        full_name: SEED_NOTE_OFFICER.name,
        bio: null,
        photo_path: null,
        phone: null,
        email: null,
        consent_profile: true,
        consent_photo: false,
        consent_phone: false,
        consent_email: false,
        kind: "member",
      },
      rolePerson(SEED_T360.linked.personId, SEED_T360.linked.name, SEED_T360.linked.t360Name),
      rolePerson(SEED_T360.namePerson.id, SEED_T360.namePerson.name, null),
      {
        id: SEED_PORTRAIT.id,
        full_name: SEED_PORTRAIT.name,
        bio: null,
        photo_path: null,
        phone: null,
        email: null,
        consent_profile: false,
        consent_photo: false,
        consent_phone: false,
        consent_email: false,
        kind: "member",
      },
      {
        id: SEED_MEMBER.personId,
        full_name: SEED_MEMBER.name,
        bio: null,
        photo_path: null,
        phone: SEED_MEMBER.phone,
        email: SEED_MEMBER.email,
        consent_profile: false,
        consent_photo: false,
        consent_phone: false,
        consent_email: false,
        kind: "member",
        auth_user_id: FAKE_PROFILE_MEMBER.id,
      },
      { ...rolePerson(SEED_BOOKING.member.personId, SEED_BOOKING.member.name, null), auth_user_id: FAKE_BOOKING_MEMBER.id },
      { ...rolePerson(SEED_BOOKING.hidden.personId, SEED_BOOKING.hidden.name, null), consent_profile: false },
      { ...rolePerson(SEED_AGENDA.speaker.personId, SEED_AGENDA.speaker.name, null), consent_profile: false },
      rolePerson(SEED_AGENDA.evaluator.personId, SEED_AGENDA.evaluator.name, null),
    ],
    storage_objects: [
      (() => {
        const png = makePng(240, 240, [[0, 65, 101], [242, 223, 116]]);
        return {
          bucket_id: "public-media" as const,
          name: SEED_PHOTO_PERSON.file,
          content_type: "image/png",
          size: png.length,
          data: png.toString("base64"),
          cache_control: "max-age=300",
          created_at: "2026-11-30T10:00:00.000Z",
        };
      })(),
    ],
    meetings: [
      {
        id: SEED_PAST_MEETING.id,
        number: SEED_PAST_MEETING.number,
        title: `Meeting #${SEED_PAST_MEETING.number}`,
        theme: "Test Theme Gratitude",
        starts_at: "2026-11-29T10:30:00.000Z",
        ends_at: "2026-11-29T12:30:00.000Z",
        status: "published",
        kind: "regular",
        venue_override: null,
        agenda: [],
        recap: null,
      },
      {
        id: SEED_BOOKING.meetingId,
        number: SEED_BOOKING.number,
        title: `Meeting #${SEED_BOOKING.number}`,
        theme: "Test Theme Booking",
        starts_at: SEED_BOOKING.startsAt,
        ends_at: "2027-01-10T12:30:00.000Z",
        status: "published",
        kind: "regular",
        venue_override: null,
        agenda: [],
        recap: null,
        role_booking: "site",
      },
      {
        id: SEED_AGENDA.meetingId,
        number: SEED_AGENDA.number,
        title: `Meeting #${SEED_AGENDA.number}`,
        theme: null,
        starts_at: SEED_AGENDA.startsAt,
        ends_at: "2027-01-17T12:15:00.000Z",
        status: "published",
        kind: "regular",
        venue_override: null,
        agenda: [],
        recap: null,
        role_booking: "site",
      },
    ],
    awards: [
      { id: SEED_CLUB_IDS.award, person_id: SEED_SHOWN.id, meeting_id: null, category: "pathways", title: "Seed Pathways Test", awarded_on: "2026-10-04", published: false },
      { id: SEED_MEMBER.awardId, person_id: SEED_MEMBER.personId, meeting_id: null, category: "contest", title: SEED_MEMBER.award, awarded_on: "2026-10-11", published: true },
    ],
    milestones: [
      { id: SEED_CLUB_IDS.milestone, happened_on: "2024-10-01", title: "Seed Milestone Test", body: null, kind: "charter", meeting_id: null, photo_id: null, published: false },
    ],
    faqs: [{ id: SEED_CLUB_IDS.faq, question: "Seed draft question?", answer: "Seed draft answer.", sort_order: 0, published: false }],
    testimonials: [{ id: SEED_CLUB_IDS.testimonial, person_id: SEED_SHOWN.id, quote: "Seed quote without consent.", consent: false, published: true, sort_order: 0 }],
    officer_terms: [
      { id: SEED_CLUB_IDS.officer, person_id: id(40), role: "Treasurer", term_label: "2026-27", starts_on: null, ends_on: null, sort_order: 5 },
      { id: SEED_NOTE_OFFICER.officerId, person_id: SEED_NOTE_OFFICER.personId, role: "Secretary", term_label: "2026-27", starts_on: null, ends_on: null, sort_order: 4 },
      { id: SEED_PORTRAIT.officerId, person_id: SEED_PORTRAIT.id, role: "Sergeant at Arms", term_label: "2026-27", starts_on: null, ends_on: null, sort_order: 7 },
    ],
  };
}

export function writeAdminSeed(file = ADMIN_SEED_FILE): string {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify(adminSeedState(), null, 2));
  return file;
}
