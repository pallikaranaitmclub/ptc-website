import type { FakeState } from "../src/lib/forms/backend/fake";

/**
 * Rows for the Wave 2 club pages (meetings, recaps, wall of fame, ExCom,
 * testimonials) on the main test servers. Invented names, fake numbers and
 * test themes only; no club facts. Milestones and FAQs are left empty on
 * purpose, so the pages show the seed from src/content/seed.ts.
 */

const id = (n: number) => `c1ab0000-0000-4000-8000-${String(n).padStart(12, "0")}`;

export const SHOWN = {
  id: id(1),
  name: "Shown Member Test",
  phone: "+91 90000 00061",
  email: "shown.member@example.com",
};
export const HIDDEN = {
  id: id(2),
  name: "Hidden Member Test",
  phone: "+91 90000 00062",
  email: "hidden.member@example.com",
};

/** 25 past published meetings, #41 to #65, one a week. #65 is the newest and has the full recap. */
export const PAST_FIRST = 41;
export const PAST_LAST = 65;
export const RECAP_NUMBER = 65;
/** A draft meeting: its page must not be found. */
export const DRAFT_NUMBER = 500;
export const RECAP = {
  theme: "Test Theme Kindness",
  recap: "Test recap first line.\nTest recap second line.",
  agenda: [
    { time: "4:00 PM", item: "Opening", who: "Sergeant at Arms" },
    { time: "4:10 PM", item: "Prepared speeches", who: "Speaker Test One" },
    { time: "5:00 PM", item: "Table Topics", who: "" },
  ],
};

const meetingId = (n: number) => id(1000 + n);
const sunday = (n: number) => new Date(Date.UTC(2025, 5, 1, 10, 30) + (n - PAST_FIRST) * 7 * 86_400_000);

export function clubSeedState(): Pick<FakeState, "meetings" | "people" | "awards" | "testimonials" | "officer_terms"> {
  const past = Array.from({ length: PAST_LAST - PAST_FIRST + 1 }, (_, i) => {
    const n = PAST_FIRST + i;
    const start = sunday(n);
    const full = n === RECAP_NUMBER;
    return {
      id: meetingId(n),
      number: n,
      title: `Meeting #${n}`,
      theme: full ? RECAP.theme : `Test theme ${n}`,
      starts_at: start.toISOString(),
      ends_at: new Date(start.getTime() + 2 * 3_600_000).toISOString(),
      status: "published" as const,
      kind: "regular" as const,
      venue_override: null,
      agenda: full ? RECAP.agenda : [],
      recap: full ? RECAP.recap : null,
    };
  });
  return {
    meetings: [
      ...past,
      {
        id: meetingId(DRAFT_NUMBER),
        number: DRAFT_NUMBER,
        title: "Draft Meeting Test",
        theme: "Draft theme must stay hidden",
        starts_at: "2026-12-27T10:30:00.000Z",
        ends_at: "2026-12-27T12:30:00.000Z",
        status: "draft",
        kind: "regular",
        venue_override: null,
        agenda: [],
        recap: null,
      },
    ],
    people: [
      {
        id: SHOWN.id,
        full_name: SHOWN.name,
        bio: null,
        photo_path: null,
        phone: SHOWN.phone,
        email: SHOWN.email,
        consent_profile: true,
        consent_photo: false,
        consent_phone: true,
        consent_email: false,
        kind: "member",
      },
      {
        id: HIDDEN.id,
        full_name: HIDDEN.name,
        bio: null,
        photo_path: null,
        phone: HIDDEN.phone,
        email: HIDDEN.email,
        consent_profile: false,
        consent_photo: true,
        consent_phone: true,
        consent_email: true,
        kind: "member",
      },
    ],
    awards: [
      { id: id(20), person_id: SHOWN.id, meeting_id: meetingId(RECAP_NUMBER), category: "meeting_award", title: "Best Speaker", awarded_on: "2025-11-16", published: true },
      { id: id(21), person_id: HIDDEN.id, meeting_id: meetingId(RECAP_NUMBER), category: "meeting_award", title: "Best Evaluator", awarded_on: "2025-11-16", published: true },
      { id: id(22), person_id: SHOWN.id, meeting_id: null, category: "contest", title: "Test Contest Winner", awarded_on: "2025-10-05", published: true },
      { id: id(23), person_id: SHOWN.id, meeting_id: null, category: "pathways", title: "Test Pathways Level 1", awarded_on: "2025-09-07", published: true },
      { id: id(24), person_id: SHOWN.id, meeting_id: meetingId(RECAP_NUMBER), category: "meeting_award", title: "Unpublished Award Test", awarded_on: "2025-11-16", published: false },
    ],
    testimonials: [
      { id: id(30), person_id: SHOWN.id, quote: "Test quote from a member who said yes.", consent: true, published: true, sort_order: 0 },
      { id: id(31), person_id: HIDDEN.id, quote: "Test quote from a hidden member.", consent: true, published: true, sort_order: 1 },
      { id: id(32), person_id: SHOWN.id, quote: "Test quote without consent.", consent: false, published: true, sort_order: 2 },
    ],
    officer_terms: [
      { id: id(40), person_id: HIDDEN.id, role: "President", term_label: "2026-27", starts_on: null, ends_on: null, sort_order: 0 },
      { id: id(41), person_id: SHOWN.id, role: "Vice President Education", term_label: "2026-27", starts_on: null, ends_on: null, sort_order: 1 },
      { id: id(42), person_id: SHOWN.id, role: "Secretary", term_label: "2025-26", starts_on: null, ends_on: null, sort_order: 0 },
    ],
  };
}
