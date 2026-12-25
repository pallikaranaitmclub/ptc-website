import type { FakeState, FakeStorageObject } from "../src/lib/forms/backend/fake";
import { makePdf, makePng } from "./image-fixtures";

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

/** Gallery: meeting #64 has public photos (generated pictures, invented captions); #65 has none. */
export const ALBUM_NUMBER = 64;
export const GALLERY_PHOTOS = Array.from({ length: 8 }, (_, i) => ({
  id: id(300 + i),
  name: `photos/${ALBUM_NUMBER}/e2e0000${i}-seed.png`,
  alt: `Test photo ${i + 1}: coloured bands`,
  caption: i % 2 === 0 ? `Test caption ${i + 1}` : null,
}));
/** Must never appear: no consent (private file), and a consented photo that is not published. */
export const HIDDEN_PHOTO = { id: id(320), name: `photos/${ALBUM_NUMBER}/e2e00020-private.png`, alt: "Hidden test photo without consent" };
export const UNPUBLISHED_PHOTO = { id: id(321), name: `photos/${ALBUM_NUMBER}/e2e00021-unpub.png`, alt: "Unpublished test photo" };
/** Photos of no meeting: the "Before we chartered" album. */
export const CHARTER_PHOTOS = [
  { id: id(322), name: "photos/before-charter/e2e00022-seed.png", alt: "Test open house flyer" },
  { id: id(323), name: "photos/before-charter/e2e00023-seed.png", alt: "Test open house group photo" },
];
export const ISSUES = {
  published: { id: id(330), number: 2, title: "Test Pulse issue two", pdf: "newsletters/2/e2e00030.pdf", cover: "newsletters/2/e2e00030-cover.png" },
  draft: { id: id(331), number: 3, title: "Draft Pulse issue three", pdf: "newsletters/3/e2e00031.pdf" },
};

const PALETTE: [number, number, number][][] = [
  [[0, 65, 101], [242, 223, 116], [119, 36, 50]],
  [[119, 36, 50], [245, 245, 245], [0, 65, 101]],
  [[0, 96, 148], [169, 178, 177], [242, 223, 116]],
  [[82, 96, 109], [0, 65, 101], [245, 245, 245]],
];

function stored(bucket: "public-media" | "private-media", name: string, data: Buffer, type: string): FakeStorageObject {
  return { bucket_id: bucket, name, content_type: type, size: data.length, data: data.toString("base64"), cache_control: "max-age=300", created_at: "2025-11-10T10:00:00.000Z" };
}

export function gallerySeedState(): Pick<FakeState, "photos" | "newsletters" | "storage_objects"> {
  const meetingIdOf = meetingId(ALBUM_NUMBER);
  const png = (i: number) => makePng(1200, 900, PALETTE[i % PALETTE.length]);
  return {
    photos: [
      ...GALLERY_PHOTOS.map((p, i) => ({
        id: p.id,
        meeting_id: meetingIdOf,
        storage_path: `public-media/${p.name}`,
        caption: p.caption,
        alt_text: p.alt,
        consent_confirmed: true,
        published: true,
        sort_order: i,
        created_at: "2025-11-10T10:00:00.000Z",
      })),
      { id: HIDDEN_PHOTO.id, meeting_id: meetingIdOf, storage_path: `private-media/${HIDDEN_PHOTO.name}`, caption: null, alt_text: HIDDEN_PHOTO.alt, consent_confirmed: false, published: true, sort_order: 20 },
      ...CHARTER_PHOTOS.map((p, i) => ({
        id: p.id,
        meeting_id: null,
        storage_path: `public-media/${p.name}`,
        caption: null,
        alt_text: p.alt,
        consent_confirmed: true,
        published: true,
        sort_order: i,
        created_at: "2025-11-10T10:00:00.000Z",
      })),
      { id: UNPUBLISHED_PHOTO.id, meeting_id: meetingIdOf, storage_path: `private-media/${UNPUBLISHED_PHOTO.name}`, caption: null, alt_text: UNPUBLISHED_PHOTO.alt, consent_confirmed: true, published: false, sort_order: 21 },
    ],
    newsletters: [
      { id: ISSUES.published.id, issue_number: 2, title: ISSUES.published.title, published_on: "2026-10-01", pdf_path: `public-media/${ISSUES.published.pdf}`, cover_path: `public-media/${ISSUES.published.cover}`, published: true },
      { id: ISSUES.draft.id, issue_number: 3, title: ISSUES.draft.title, published_on: "2026-11-01", pdf_path: `private-media/${ISSUES.draft.pdf}`, cover_path: null, published: false },
    ],
    storage_objects: [
      ...GALLERY_PHOTOS.map((p, i) => stored("public-media", p.name, png(i), "image/png")),
      ...CHARTER_PHOTOS.map((p, i) => stored("public-media", p.name, png(i + 1), "image/png")),
      stored("private-media", HIDDEN_PHOTO.name, png(1), "image/png"),
      stored("private-media", UNPUBLISHED_PHOTO.name, png(2), "image/png"),
      stored("public-media", ISSUES.published.pdf, makePdf("Test Pulse issue two"), "application/pdf"),
      stored("public-media", ISSUES.published.cover, makePng(600, 800, PALETTE[0]), "image/png"),
      stored("private-media", ISSUES.draft.pdf, makePdf("Draft issue"), "application/pdf"),
    ],
  };
}

export function clubSeedState(): Pick<FakeState, "meetings" | "people" | "awards" | "vote_winners" | "testimonials" | "officer_terms" | "photos" | "newsletters" | "storage_objects"> {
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
    ...gallerySeedState(),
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
    // Saved after the vote at the meeting before the recap one: shown on the wall by themselves, with consent only.
    vote_winners: [
      { id: id(25), meeting_id: meetingId(RECAP_NUMBER - 1), category: "best_table_topics", candidate_name: SHOWN.name, person_id: SHOWN.id },
      { id: id(26), meeting_id: meetingId(RECAP_NUMBER - 1), category: "best_evaluator", candidate_name: HIDDEN.name, person_id: HIDDEN.id },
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
