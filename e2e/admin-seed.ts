import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { FakeState } from "../src/lib/forms/backend/fake";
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
];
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

export function adminSeedState(): Partial<FakeState> {
  return {
    guest_registrations: SEED_GUESTS.map((g, i) => ({
      id: id(1 + i),
      full_name: g.name,
      phone: g.phone,
      email: null,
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
    ],
    awards: [
      { id: SEED_CLUB_IDS.award, person_id: SEED_SHOWN.id, meeting_id: null, category: "pathways", title: "Seed Pathways Test", awarded_on: "2026-10-04", published: false },
    ],
    milestones: [
      { id: SEED_CLUB_IDS.milestone, happened_on: "2024-10-01", title: "Seed Milestone Test", body: null, kind: "charter", meeting_id: null, photo_id: null, published: false },
    ],
    faqs: [{ id: SEED_CLUB_IDS.faq, question: "Seed draft question?", answer: "Seed draft answer.", sort_order: 0, published: false }],
    testimonials: [{ id: SEED_CLUB_IDS.testimonial, person_id: SEED_SHOWN.id, quote: "Seed quote without consent.", consent: false, published: true, sort_order: 0 }],
    officer_terms: [
      { id: SEED_CLUB_IDS.officer, person_id: id(40), role: "Treasurer", term_label: "2026-27", starts_on: null, ends_on: null, sort_order: 5 },
      { id: SEED_NOTE_OFFICER.officerId, person_id: SEED_NOTE_OFFICER.personId, role: "Secretary", term_label: "2026-27", starts_on: null, ends_on: null, sort_order: 4 },
    ],
  };
}

export function writeAdminSeed(file = ADMIN_SEED_FILE): string {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify(adminSeedState(), null, 2));
  return file;
}
