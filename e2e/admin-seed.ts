import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { FakeState } from "../src/lib/forms/backend/fake";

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
    ],
  };
}

export function writeAdminSeed(file = ADMIN_SEED_FILE): string {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify(adminSeedState(), null, 2));
  return file;
}
