/**
 * F13 contract tests: the fake adapter must answer like the real write
 * doors. Every case runs against the fake. When a Postgres is reachable
 * (default 127.0.0.1:54329, user postgres; override with PTC_CONTRACT_PG*
 * variables) the same cases also run as SQL against a fresh database built
 * from supabase/tests/shim.sql and every migration, as the anon role, the
 * way PostgREST calls them. Without Postgres that part is reported skipped.
 * H7 adds the RSVP and guestbook write doors and the public_guestbook and
 * public_celebration read doors, against the same seeded rows in both.
 * Wave 2 adds the read doors the content pages use (public_meetings,
 * public_meeting, public_awards, public_milestones, public_faqs,
 * public_excom, public_testimonials, public_photos), so the consent masking
 * the fake applies is checked against the SQL. Photo kinds
 * (20261203090000_photo_kinds.sql) add the kind to public_photos and the
 * consented, published poster to public_meetings and public_meeting.
 * Leaders' messages and officer notes (20261207090000_leader_messages.sql)
 * add each chief guest's message to public_celebration and public_meeting
 * (its chief_guests) and each officer's note to public_excom, masked by the
 * person's consent like the rest of the row.
 * The role board (20261211090000_role_board.sql) adds public_meeting_roles:
 * T360 roles only for a published meeting matched one to one by India date,
 * the site name only with consent, never the T360 name, and the time of the
 * newest good sync run.
 * The meeting agenda (20261217090000_meeting_agenda.sql) adds
 * public_meeting_agenda: a published website-booked meeting's agenda plan
 * and every slot with its details, names masked as in public_meeting_slots.
 * Visitor stats (20261218090000_visitor_stats.sql) add record_site_visit:
 * the gate, every value checked, 120 page views an hour per visitor code and
 * 600 an hour per daily IP code.
 * Weekly emails (20261219090000_weekly_emails.sql) add weekly_emails_stop:
 * a known stop-link token answers true (again true), anything else false.
 * Guest invites (20261220090000_guest_invites.sql) add the invite code and
 * the opt-in to submit_guest_registration (an unknown or malformed code is
 * ignored, the guest still saved) and guest_emails_stop (anything but a
 * known token: false).
 */
import { spawnSync } from "node:child_process";
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { indiaDate } from "../visit-dates";
import { FakeFormsBackend, FakeStore, type FakeState } from "./fake";
import { DoorError, type DoorsBackend } from "./types";

const GATE = "test-gate-secret-not-real";
const RUN = Math.random().toString(36).slice(2, 8);

function addDays(ymd: string, days: number): string {
  return new Date(Date.parse(`${ymd}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
}

const today = indiaDate(new Date());

type Value = string | number | boolean | null;
type Call =
  | { door: "submit_guest_registration"; args: Record<string, Value> }
  | { door: "submit_contact_message"; args: Record<string, Value> }
  | { door: "mark_alert_status"; args: Record<string, Value> }
  | { door: "guest_then_mark"; args: Record<string, Value> }
  | { door: "submit_rsvp"; args: Record<string, Value> }
  | { door: "submit_guestbook_entry"; args: Record<string, Value> }
  | { door: "public_guestbook"; args: { p_limit: number; p_offset: number } }
  | { door: "public_celebration"; args: Record<string, never> }
  | { door: "read"; args: { fn: ReadDoor; arg?: number | null } }
  | { door: "meeting_roles"; args: { p_number: number } }
  | { door: "meeting_slots"; args: { p_number: number } }
  | { door: "meeting_agenda"; args: { p_number: number } }
  | { door: "record_site_visit"; args: Record<string, Value> }
  | { door: "weekly_emails_stop"; args: { p_token: string | null } }
  | { door: "guest_emails_stop"; args: { p_token: string | null } };
type ReadDoor =
  | "public_meetings"
  | "public_meeting"
  | "public_awards"
  | "public_milestones"
  | "public_faqs"
  | "public_excom"
  | "public_testimonials"
  | "public_photos";
type Outcome = string; // "ok:uuid", "ok:true", "ok:false", "ok:<json>" or "PT400 invalid_input visit_date"

function guest(ip: string, over: Record<string, Value> = {}): Call {
  return {
    door: "submit_guest_registration",
    args: {
      p_gate_secret: GATE,
      p_ip_hash: ip,
      p_full_name: "Contract Guest",
      p_phone: "+91 90000 00001",
      p_email: null,
      p_visit_date: addDays(today, 7),
      p_heard_from: null,
      p_consent: true,
      ...over,
    },
  };
}

function contact(ip: string, over: Record<string, Value> = {}): Call {
  return {
    door: "submit_contact_message",
    args: {
      p_gate_secret: GATE,
      p_ip_hash: ip,
      p_full_name: "Contract Asker",
      p_email: "asker@example.com",
      p_phone: null,
      p_message: "When do you meet?",
      p_consent: true,
      ...over,
    },
  };
}

function mark(over: Record<string, Value> = {}): Call {
  return {
    door: "mark_alert_status",
    args: { p_gate_secret: GATE, p_form: "guest_registration", p_id: "00000000-0000-4000-8000-000000000000", p_status: "sent", ...over },
  };
}

const ip = (name: string) => `ip-${RUN}-${name}`;

// Rows both the fake and the SQL database start with (H7). Times are relative to now.
const NOW = Date.now();
const HOUR = 3_600_000;
const at = (hours: number) => new Date(NOW + hours * HOUR).toISOString();
const uuid = (prefix: string, n: number) => `${prefix}000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const M = {
  open: uuid("c1", 100),
  past: uuid("c1", 90),
  draftMilestone: uuid("c1", 101),
  inProgress: uuid("c1", 99),
  draft: uuid("c1", 98),
  twin: uuid("c1", 97),
  site: uuid("c1", 96),
  siteDraft: uuid("c1", 95),
};
const P = { a: uuid("c2", 1), b: uuid("c2", 2), c: uuid("c2", 3) };
const STOP_TOKEN = "5a".repeat(32);
const W = [1, 2, 3, 4, 5, 6].map((n) => uuid("c3", n));

const PH = {
  pub: uuid("c4", 1),
  noConsent: uuid("c4", 2),
  unpublished: uuid("c4", 3),
  loose: uuid("c4", 4),
  poster: uuid("c4", 5),
  group: uuid("c4", 6),
  winner: uuid("c4", 7),
  posterNoConsent: uuid("c4", 8),
  posterUnpublished: uuid("c4", 9),
  posterDraft: uuid("c4", 10),
};

// Role board: T360 meetings by India date. One for the open meeting (#100), two on the past meeting's date,
// one on the date the in-progress meeting shares with its twin (#97), one on a draft's date, one with no site meeting.
const T = { open: uuid("d1", 1), pastA: uuid("d1", 2), pastB: uuid("d1", 3), twinDay: uuid("d1", 4), draft: uuid("d1", 5), alone: uuid("d1", 6), site: uuid("d1", 7) };
const AGENDA_URL = "https://app.t360.in/weblogin/pallikaranai-toastmasters-club/agenda/4321/0f1e2d3c-4b5a-4968-8776-655443322110";
const india = (iso: string) => indiaDate(new Date(iso));
const t360Meeting = (id: string, iso: string, n: number | null) => ({
  t360_meeting_id: id,
  meeting_date: india(iso),
  t360_number: n,
  start_time: "16:00:00",
  end_time: "18:00:00",
  agenda_url: AGENDA_URL,
});
const t360Role = (n: number, meeting: string, role_name: string, status: "open" | "booked", t360_name: string | null, person_id: string | null, classification: string | null = null) => ({
  id: uuid("d2", n),
  t360_role_id: uuid("d3", n),
  t360_meeting_id: meeting,
  role_name,
  classification,
  status,
  t360_name,
  person_id,
});

// The agenda changes of the website-booked meeting (no pairings: they need its slots to exist first).
const SITE_PLAN = { segments: [{ key: "custom", title: "Club business", who: "Secretary", minutes: 5, hidden: false }], pairings: [] };

const SEED: Pick<
  FakeState,
  | "meetings"
  | "people"
  | "meeting_guests"
  | "guestbook_entries"
  | "photos"
  | "awards"
  | "vote_winners"
  | "milestones"
  | "faqs"
  | "officer_terms"
  | "testimonials"
  | "t360_meetings"
  | "meeting_roles"
  | "t360_sync_runs"
  | "meeting_role_slots"
  | "email_tokens"
> = {
  meetings: [
    { id: M.open, number: 100, title: "Contract Celebration", theme: null, starts_at: at(168), ends_at: at(170), status: "published", kind: "milestone", venue_override: null, agenda: [{ time: "4:00 PM", item: "Welcome" }] },
    { id: M.past, number: 90, title: "Past Milestone", theme: "Old", starts_at: at(-720), ends_at: at(-718), status: "published", kind: "milestone", venue_override: "Test Hall", agenda: [] },
    { id: M.draftMilestone, number: 101, title: "Draft Milestone", theme: null, starts_at: at(72), ends_at: at(74), status: "draft", kind: "milestone", venue_override: null, agenda: [] },
    { id: M.inProgress, number: 99, title: "In Progress", theme: null, starts_at: at(-1), ends_at: at(1), status: "published", kind: "regular", venue_override: null, agenda: [] },
    { id: M.draft, number: 98, title: "Draft Regular", theme: null, starts_at: at(48), ends_at: at(50), status: "draft", kind: "regular", venue_override: null, agenda: [] },
    // Role board: a second published meeting on the in-progress meeting's India date (one second earlier).
    { id: M.twin, number: 97, title: "Same Day Twin", theme: null, starts_at: new Date(NOW - HOUR - 1000).toISOString(), ends_at: at(1), status: "published", kind: "regular", venue_override: null, agenda: [] },
    // Role booking on the website: a published website-booked meeting (with a T360 meeting on its date too) and a draft one.
    { id: M.site, number: 96, title: "Site Booked", theme: null, starts_at: at(240), ends_at: at(242), status: "published", kind: "regular", venue_override: null, agenda: [], role_booking: "site", agenda_plan: SITE_PLAN },
    { id: M.siteDraft, number: 95, title: "Site Draft", theme: null, starts_at: at(264), ends_at: at(266), status: "draft", kind: "regular", venue_override: null, agenda: [], role_booking: "site" },
  ],
  people: [
    { id: P.a, full_name: "Contract Guest A", bio: "Bio A", photo_path: "public-media/people/contract-a.jpg", phone: "+91 90000 00021", email: "a@example.com", consent_profile: true, consent_photo: true, consent_phone: false, consent_email: true },
    { id: P.b, full_name: "Contract Guest B", bio: "Hidden", photo_path: null, phone: "+91 90000 00022", email: "b@example.com", consent_profile: false, consent_photo: false, consent_phone: true, consent_email: true },
    { id: P.c, full_name: "Contract Guest C", bio: null, photo_path: "private-media/people/contract-c.jpg", phone: "+91 90000 00023", email: "c@example.com", consent_profile: true, consent_photo: false, consent_phone: true, consent_email: false },
  ],
  // Leaders' messages (20261207090000_leader_messages.sql): A has one with line breaks, B is not public
  // (the message must never show), C's is blank (null in the door); the past meeting has a guest too.
  meeting_guests: [
    { meeting_id: M.open, person_id: P.a, role_label: "Chief Guest", sort_order: 2, message: "Congratulations, PTC!\nKeep growing." },
    { meeting_id: M.open, person_id: P.b, role_label: "Chief Guest", sort_order: 0, message: "Hidden leader message" },
    { meeting_id: M.open, person_id: P.c, role_label: "Guest of Honour", sort_order: 1, message: "   " },
    { meeting_id: M.past, person_id: P.c, role_label: "Club Mentor", sort_order: 0, message: "<b>Well done</b> & thank you" },
  ],
  guestbook_entries: [
    { id: W[0], display_name: "Oldest Wisher", message: "First!", relation: "Member", status: "approved", created_at: at(-72) },
    { id: W[1], display_name: "Tie Wisher One", message: "Line one\nLine two", relation: null, status: "approved", created_at: at(-48) },
    { id: W[2], display_name: "கவியா 🎉", message: "<b>வாழ்த்துகள்</b> 100!", relation: "Guest", status: "approved", created_at: at(-24) },
    { id: W[3], display_name: "Pending Wisher", message: "Not yet", relation: null, status: "pending", created_at: at(-1) },
    { id: W[4], display_name: "Rejected Wisher", message: "No", relation: null, status: "rejected", created_at: at(-0.5) },
    { id: W[5], display_name: "Tie Wisher Two", message: "Same time", relation: "Family or friend", status: "approved", created_at: at(-48) },
  ],
  photos: [
    { id: PH.pub, meeting_id: M.past, storage_path: "public-media/photos/contract-1.jpg", caption: "Stage", alt_text: "A speaker", consent_confirmed: true, published: true, sort_order: 1 },
    { id: PH.noConsent, meeting_id: M.past, storage_path: "private-media/photos/contract-2.jpg", caption: null, alt_text: null, consent_confirmed: false, published: true, sort_order: 0 },
    { id: PH.unpublished, meeting_id: M.past, storage_path: "public-media/photos/contract-3.jpg", caption: null, alt_text: null, consent_confirmed: true, published: false, sort_order: 2 },
    { id: PH.loose, meeting_id: null, storage_path: "public-media/photos/contract-4.jpg", caption: "Group", alt_text: "Members", consent_confirmed: true, published: true, sort_order: 3 },
    // Photo kinds: a poster, a group photo and a winner photo of the past meeting are public;
    // posters without consent, unpublished, or of a draft meeting are never shown.
    { id: PH.poster, meeting_id: M.past, storage_path: "public-media/photos/contract-poster.jpg", caption: "Poster caption", alt_text: "Meeting poster", consent_confirmed: true, published: true, sort_order: 4, kind: "poster" },
    { id: PH.group, meeting_id: M.past, storage_path: "public-media/photos/contract-group.jpg", caption: null, alt_text: "Everyone together", consent_confirmed: true, published: true, sort_order: 5, kind: "group" },
    { id: PH.winner, meeting_id: M.past, storage_path: "public-media/photos/contract-winner.jpg", caption: "Best Speaker", alt_text: "Winner with ribbon", consent_confirmed: true, published: true, sort_order: 6, kind: "winner" },
    { id: PH.posterNoConsent, meeting_id: M.open, storage_path: "private-media/photos/contract-poster-nc.jpg", caption: null, alt_text: "Hidden poster", consent_confirmed: false, published: true, sort_order: 7, kind: "poster" },
    { id: PH.posterUnpublished, meeting_id: M.inProgress, storage_path: "public-media/photos/contract-poster-up.jpg", caption: null, alt_text: "Unpublished poster", consent_confirmed: true, published: false, sort_order: 8, kind: "poster" },
    { id: PH.posterDraft, meeting_id: M.draft, storage_path: "public-media/photos/contract-poster-draft.jpg", caption: null, alt_text: "Draft poster", consent_confirmed: true, published: true, sort_order: 9, kind: "poster" },
  ],
  awards: [
    { id: uuid("c5", 1), person_id: P.a, meeting_id: M.past, category: "meeting_award", title: "Best Speaker", awarded_on: "2026-11-01", published: true },
    { id: uuid("c5", 2), person_id: P.b, meeting_id: M.past, category: "meeting_award", title: "Best Evaluator", awarded_on: "2026-11-02", published: true },
    { id: uuid("c5", 3), person_id: P.a, meeting_id: M.past, category: "meeting_award", title: "Unpublished Award", awarded_on: "2026-11-03", published: false },
    { id: uuid("c5", 4), person_id: P.c, meeting_id: null, category: "contest", title: "Contest Winner", awarded_on: "2026-10-04", published: true },
    { id: uuid("c5", 5), person_id: P.a, meeting_id: M.draft, category: "pathways", title: "Level 1", awarded_on: "2026-09-05", published: true },
  ],
  // Winners of the past meeting: A is already an award above, B said no, a guest has no person, C is new. The open meeting is not over.
  vote_winners: [
    { id: uuid("d5", 1), meeting_id: M.past, category: "best_speaker", candidate_name: "Contract Guest A", person_id: P.a },
    { id: uuid("d5", 2), meeting_id: M.past, category: "best_evaluator", candidate_name: "Contract Guest B", person_id: P.b },
    { id: uuid("d5", 3), meeting_id: M.past, category: "best_role_player", candidate_name: "Contract Visitor", person_id: null },
    { id: uuid("d5", 4), meeting_id: M.past, category: "best_table_topics", candidate_name: "Contract Guest C", person_id: P.c },
    { id: uuid("d5", 5), meeting_id: M.open, category: "best_speaker", candidate_name: "Contract Guest C", person_id: P.c },
  ],
  milestones: [
    { id: uuid("c6", 1), happened_on: "2024-10-01", title: "Chartered", body: "The start", kind: "charter", meeting_id: null, photo_id: PH.pub, published: true },
    { id: uuid("c6", 2), happened_on: "2026-10-01", title: "Past meeting", body: null, kind: "milestone", meeting_id: M.past, photo_id: PH.noConsent, published: true },
    { id: uuid("c6", 3), happened_on: "2026-11-01", title: "Draft meeting", body: null, kind: "other", meeting_id: M.draft, photo_id: null, published: true },
    { id: uuid("c6", 4), happened_on: "2026-12-01", title: "Hidden", body: null, kind: "other", meeting_id: null, photo_id: null, published: false },
  ],
  faqs: [
    { id: uuid("c7", 1), question: "Second?", answer: "Two", sort_order: 2, published: true },
    { id: uuid("c7", 2), question: "First?", answer: "One", sort_order: 1, published: true },
    { id: uuid("c7", 3), question: "Draft?", answer: "No", sort_order: 0, published: false },
  ],
  officer_terms: [
    { id: uuid("c8", 1), person_id: P.a, role: "Secretary", term_label: "2025-26", starts_on: "2025-07-01", ends_on: "2026-06-30", sort_order: 4 },
    // Officer notes: shown only with a public person; a blank note is null.
    { id: uuid("c8", 2), person_id: P.a, role: "President", term_label: "2026-27", starts_on: null, ends_on: null, sort_order: 0, note: "Leading taught me to listen.\nAnd to plan." },
    { id: uuid("c8", 3), person_id: P.b, role: "Vice President Education", term_label: "2026-27", starts_on: null, ends_on: null, sort_order: 1, note: "Hidden officer note" },
    { id: uuid("c8", 4), person_id: P.c, role: "Vice President Membership", term_label: "2026-27", starts_on: null, ends_on: null, sort_order: 2, note: "\n\t " },
  ],
  testimonials: [
    // Bylines: shown only with a shown quote, trimmed; a blank byline is null.
    { id: uuid("c9", 1), person_id: P.c, quote: "Third quote", consent: true, published: true, sort_order: 3, byline: " \t " },
    { id: uuid("c9", 2), person_id: P.a, quote: "First quote", consent: true, published: true, sort_order: 1, byline: "  Founding member " },
    { id: uuid("c9", 3), person_id: P.b, quote: "Hidden person", consent: true, published: true, sort_order: 0, byline: "Hidden byline" },
    { id: uuid("c9", 4), person_id: P.c, quote: "No consent", consent: false, published: true, sort_order: 2, byline: "No consent byline" },
    { id: uuid("c9", 5), person_id: P.a, quote: "Not published", consent: true, published: false, sort_order: 4, byline: null },
  ],
  t360_meetings: [
    t360Meeting(T.open, at(168), 4321),
    t360Meeting(T.pastA, at(-720), 4300),
    t360Meeting(T.pastB, at(-720), null),
    t360Meeting(T.twinDay, at(-1), 4320),
    t360Meeting(T.draft, at(48), 4322),
    { ...t360Meeting(T.alone, at(24 * 30), 4330), agenda_url: null, start_time: null, end_time: null },
    t360Meeting(T.site, at(240), 4396),
  ],
  meeting_roles: [
    t360Role(1, T.open, "Toastmaster of the Day", "booked", "Contract T360 A", P.a, "Key roles"),
    t360Role(2, T.open, "General Evaluator", "open", null, null, "Key roles"),
    t360Role(3, T.open, "Prepared Speaker 1", "booked", "Contract T360 B", P.b, "Speakers"),
    t360Role(4, T.open, "Timer", "booked", "Contract T360 Unlinked", null, "Tag roles"),
    t360Role(5, T.open, "Table Topics Speaker 2", "open", null, null),
    t360Role(6, T.pastA, "Timer", "booked", "Contract T360 A", P.a),
    t360Role(7, T.pastB, "Grammarian", "open", null, null),
    t360Role(8, T.twinDay, "Ah Counter", "open", null, null),
    t360Role(9, T.draft, "Grammarian", "booked", "Contract T360 C", P.c),
    t360Role(10, T.alone, "Other Meeting Role", "booked", "Contract T360 A", P.a),
    t360Role(11, T.site, "Timer", "booked", "Contract T360 A", P.a),
  ],
  // The newest good run counts; a refused or unauthorized run after it does not.
  t360_sync_runs: [
    { id: 1, ran_at: at(-5), outcome: "ok", meetings: 5, roles: 10, error_code: null },
    { id: 2, ran_at: at(-2), outcome: "ok", meetings: 5, roles: 10, error_code: null },
    { id: 3, ran_at: at(-1), outcome: "refused", meetings: 0, roles: 0, error_code: "bad_agenda_url" },
    { id: 4, ran_at: at(-0.5), outcome: "unauthorized", meetings: 0, roles: 0, error_code: "bad_secret" },
  ],
  // Weekly emails: Contract Guest A's stop-link token (the database makes a random one; the seed sets it).
  email_tokens: [{ person_id: P.a, token: STOP_TOKEN }],
  meeting_role_slots: [
    { id: uuid("d4", 1), meeting_id: M.site, role_name: "Timer", person_id: null, guest_name: null },
    { id: uuid("d4", 2), meeting_id: M.site, role_name: "Prepared Speaker 3", person_id: P.a, guest_name: null, speech_title: "Contract Speech", pathways_level: 3, minutes_min: 5, minutes_max: 7 },
    { id: uuid("d4", 3), meeting_id: M.site, role_name: "Evaluator 1", person_id: P.b, guest_name: null },
    { id: uuid("d4", 4), meeting_id: M.site, role_name: "Grammarian", person_id: null, guest_name: "Contract Visitor" },
    { id: uuid("d4", 5), meeting_id: M.siteDraft, role_name: "Timer", person_id: null, guest_name: null },
    { id: uuid("d4", 6), meeting_id: M.open, role_name: "Timer", person_id: null, guest_name: null },
  ],
};

function rsvp(ipName: string, over: Record<string, Value> = {}): Call {
  return {
    door: "submit_rsvp",
    args: {
      p_gate_secret: GATE,
      p_ip_hash: ip(ipName),
      p_meeting_number: 100,
      p_full_name: "Contract Rsvp",
      p_phone: "+91 90000 00031",
      p_email: null,
      p_attendee_type: "member",
      p_party_size: 1,
      p_consent: true,
      ...over,
    },
  };
}

function wish(ipName: string, over: Record<string, Value> = {}): Call {
  return {
    door: "submit_guestbook_entry",
    args: { p_gate_secret: GATE, p_ip_hash: ip(ipName), p_display_name: "Contract Wisher", p_message: "Happy 100th!", p_relation: null, ...over },
  };
}

/** A page view by this visitor code and IP code (a hex digit, repeated to 32). */
function visit(digit: string, over: Record<string, Value> = {}): Call {
  return {
    door: "record_site_visit",
    args: {
      p_gate_secret: GATE,
      p_kind: "view",
      p_visitor_code: digit.repeat(32),
      p_path: "/visit",
      p_referrer_host: "www.google.com",
      p_source: "google",
      p_utm_source: "google",
      p_utm_medium: "cpc",
      p_utm_campaign: "dec-poster",
      p_device: "phone",
      p_country: "IN",
      p_ip_code: digit.repeat(32),
      ...over,
    },
  };
}

const book = (p_limit: number, p_offset: number): Call => ({ door: "public_guestbook", args: { p_limit, p_offset } });

/** Sorted keys, timestamps as ISO UTC: the same value from jsonb text and from the fake. */
function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.keys(value)
        .sort()
        .map((k) => [k, canonical((value as Record<string, unknown>)[k])]),
    );
  }
  if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}(:\d{2})?)$/.test(value)) {
    return new Date(value).toISOString();
  }
  return value;
}

const okJson = (value: unknown): Outcome => `ok:${JSON.stringify(canonical(value))}`;

/** Read results arrive as "ok:<json>"; compare them in canonical form. */
function normalise(outcome: Outcome): Outcome {
  const m = /^ok:([[{][\s\S]*|null)$/.exec(outcome);
  return m ? okJson(JSON.parse(m[1])) : outcome;
}

const listed = (...rows: (typeof SEED.guestbook_entries)[number][]) =>
  okJson(rows.map((r) => ({ id: r.id, display_name: r.display_name, message: r.message, relation: r.relation, created_at: r.created_at })));
const [w1, w2, w3, , , w6] = SEED.guestbook_entries;
const ALL_APPROVED = listed(w3, w2, w6, w1);

const CELEBRATION = okJson({
  id: M.open,
  number: 100,
  title: "Contract Celebration",
  theme: null,
  starts_at: SEED.meetings[0].starts_at,
  ends_at: SEED.meetings[0].ends_at,
  venue_override: null,
  agenda: [{ time: "4:00 PM", item: "Welcome" }],
  chief_guests: [
    { person_id: P.c, full_name: "Contract Guest C", role_label: "Guest of Honour", bio: null, photo_path: null, phone: "+91 90000 00023", email: null, message: null },
    {
      person_id: P.a,
      full_name: "Contract Guest A",
      role_label: "Chief Guest",
      bio: "Bio A",
      photo_path: "public-media/people/contract-a.jpg",
      phone: null,
      email: "a@example.com",
      message: "Congratulations, PTC!\nKeep growing.",
    },
  ],
});
const OPEN_GUESTS = (JSON.parse(CELEBRATION.slice(3)) as { chief_guests: unknown[] }).chief_guests;
const PAST_GUESTS = [
  { person_id: P.c, full_name: "Contract Guest C", role_label: "Club Mentor", bio: null, photo_path: null, phone: "+91 90000 00023", email: null, message: "<b>Well done</b> & thank you" },
];

const read = (fn: ReadDoor, arg?: number | null): Call => ({ door: "read", args: { fn, arg } });
const POSTER = { poster_path: "public-media/photos/contract-poster.jpg", poster_alt_text: "Meeting poster" };
const NO_POSTER = { poster_path: null, poster_alt_text: null };
const pastRow = { id: M.past, number: 90, title: "Past Milestone", theme: "Old", starts_at: SEED.meetings[1].starts_at, ends_at: SEED.meetings[1].ends_at, kind: "milestone", venue_override: "Test Hall", ...POSTER };
const meetingRow = (m: (typeof SEED.meetings)[number]) => ({
  id: m.id,
  number: m.number,
  title: m.title,
  theme: m.theme,
  starts_at: m.starts_at,
  ends_at: m.ends_at,
  kind: m.kind,
  venue_override: m.venue_override,
  ...(m.id === M.past ? POSTER : NO_POSTER),
});
const PUBLISHED_MEETINGS = okJson([SEED.meetings[6], SEED.meetings[0], SEED.meetings[3], SEED.meetings[5], SEED.meetings[1]].map(meetingRow));

const roleRow = (role_name: string, status: "open" | "booked", display_name: string | null, classification: string | null) => ({
  role_name,
  classification,
  status,
  display_name,
  agenda_url: AGENDA_URL,
  last_synced_at: at(-2),
});
/** By role name, as both sides list them for the comparison. */
const OPEN_MEETING_ROLES = okJson([
  roleRow("General Evaluator", "open", null, "Key roles"),
  roleRow("Prepared Speaker 1", "booked", null, "Speakers"),
  roleRow("Table Topics Speaker 2", "open", null, null),
  roleRow("Timer", "booked", null, "Tag roles"),
  roleRow("Toastmaster of the Day", "booked", "Contract Guest A", "Key roles"),
]);
const roles = (p_number: number): Call => ({ door: "meeting_roles", args: { p_number } });
const slots = (p_number: number): Call => ({ door: "meeting_slots", args: { p_number } });
const slotRow = (n: number, role_name: string, status: "open" | "booked", display_name: string | null) => ({ slot_id: uuid("d4", n), role_name, status, display_name });
const agenda = (p_number: number): Call => ({ door: "meeting_agenda", args: { p_number } });
const NO_DETAILS: Record<string, string | number | null> = { speech_title: null, pathways_path: null, pathways_level: null, project: null, minutes_min: null, minutes_max: null, word: null, idiom: null, quote: null, theme: null };
const agendaSlot = (n: number, role_name: string, status: "open" | "booked", display_name: string | null, details: Partial<typeof NO_DETAILS> = {}) => ({
  ...slotRow(n, role_name, status, display_name),
  ...NO_DETAILS,
  ...details,
});

const AWARDS = okJson([
  { id: uuid("c5", 1), person_id: P.a, full_name: "Contract Guest A", category: "meeting_award", title: "Best Speaker", awarded_on: "2026-11-01", meeting_number: 90 },
  { id: uuid("c5", 4), person_id: P.c, full_name: "Contract Guest C", category: "contest", title: "Contest Winner", awarded_on: "2026-10-04", meeting_number: null },
  { id: uuid("c5", 5), person_id: P.a, full_name: "Contract Guest A", category: "pathways", title: "Level 1", awarded_on: "2026-09-05", meeting_number: null },
  { id: uuid("d5", 4), person_id: P.c, full_name: "Contract Guest C", category: "meeting_award", title: "Best Table Topics Speaker", awarded_on: indiaDate(new Date(at(-720))), meeting_number: 90 },
].toSorted((a, b) => (a.awarded_on < b.awarded_on ? 1 : a.awarded_on > b.awarded_on ? -1 : a.title < b.title ? -1 : 1)));

const MILESTONES = okJson([
  { id: uuid("c6", 1), happened_on: "2024-10-01", title: "Chartered", body: "The start", kind: "charter", meeting_number: null, photo_path: "public-media/photos/contract-1.jpg", photo_alt_text: "A speaker" },
  { id: uuid("c6", 2), happened_on: "2026-10-01", title: "Past meeting", body: null, kind: "milestone", meeting_number: 90, photo_path: null, photo_alt_text: null },
  { id: uuid("c6", 3), happened_on: "2026-11-01", title: "Draft meeting", body: null, kind: "other", meeting_number: null, photo_path: null, photo_alt_text: null },
]);

const FAQS = okJson([
  { id: uuid("c7", 2), question: "First?", answer: "One", sort_order: 1 },
  { id: uuid("c7", 1), question: "Second?", answer: "Two", sort_order: 2 },
]);

const EXCOM = okJson([
  { term_label: "2026-27", role: "President", sort_order: 0, starts_on: null, ends_on: null, person_id: P.a, full_name: "Contract Guest A", photo_path: "public-media/people/contract-a.jpg", phone: null, email: "a@example.com", note: "Leading taught me to listen.\nAnd to plan." },
  { term_label: "2026-27", role: "Vice President Membership", sort_order: 2, starts_on: null, ends_on: null, person_id: P.c, full_name: "Contract Guest C", photo_path: null, phone: "+91 90000 00023", email: null, note: null },
  { term_label: "2025-26", role: "Secretary", sort_order: 4, starts_on: "2025-07-01", ends_on: "2026-06-30", person_id: P.a, full_name: "Contract Guest A", photo_path: "public-media/people/contract-a.jpg", phone: null, email: "a@example.com", note: null },
]);

const TESTIMONIALS = okJson([
  { id: uuid("c9", 2), person_id: P.a, full_name: "Contract Guest A", photo_path: "public-media/people/contract-a.jpg", quote: "First quote", sort_order: 1, byline: "Founding member" },
  { id: uuid("c9", 1), person_id: P.c, full_name: "Contract Guest C", photo_path: null, quote: "Third quote", sort_order: 3, byline: null },
]);

const photoRow = (p: (typeof SEED.photos)[number], meeting_number: number | null) => ({
  id: p.id,
  meeting_number,
  storage_path: p.storage_path,
  caption: p.caption,
  alt_text: p.alt_text,
  sort_order: p.sort_order,
  // a row saved without a kind is a moment (the column default)
  kind: p.kind ?? "moment",
});
const photoById = (id: string) => SEED.photos.find((p) => p.id === id)!;

type Case = { name: string; calls: Call[]; expected: Outcome[] };

const CASES: Case[] = [
  { name: "guest ok", calls: [guest(ip("g1"))], expected: ["ok:uuid"] },
  { name: "guest Tamil and emoji name", calls: [guest(ip("g2"), { p_full_name: "கவியா 🎤" })], expected: ["ok:uuid"] },
  { name: "guest today", calls: [guest(ip("g3"), { p_visit_date: today })], expected: ["ok:uuid"] },
  { name: "guest 366 days ahead", calls: [guest(ip("g4"), { p_visit_date: addDays(today, 366) })], expected: ["ok:uuid"] },
  { name: "guest wrong gate", calls: [guest(ip("g5"), { p_gate_secret: "wrong" })], expected: ["PT403 gate_rejected"] },
  { name: "guest empty gate", calls: [guest(ip("g6"), { p_gate_secret: "" })], expected: ["PT403 gate_rejected"] },
  { name: "gate checked before inputs", calls: [guest(ip("g7"), { p_gate_secret: "wrong", p_full_name: null })], expected: ["PT403 gate_rejected"] },
  { name: "guest missing ip hash", calls: [guest("", {})], expected: ["PT400 invalid_input ip_hash"] },
  { name: "guest blank name", calls: [guest(ip("g8"), { p_full_name: "   " })], expected: ["PT400 invalid_input full_name"] },
  { name: "guest name 100", calls: [guest(ip("g9"), { p_full_name: "a".repeat(100) })], expected: ["ok:uuid"] },
  { name: "guest name 101", calls: [guest(ip("g10"), { p_full_name: "a".repeat(101) })], expected: ["PT400 invalid_input full_name"] },
  { name: "guest emoji name 100", calls: [guest(ip("g11"), { p_full_name: "😀".repeat(100) })], expected: ["ok:uuid"] },
  { name: "guest missing phone", calls: [guest(ip("g12"), { p_phone: null })], expected: ["PT400 invalid_input phone"] },
  { name: "guest bad phone", calls: [guest(ip("g13"), { p_phone: "call me" })], expected: ["PT400 invalid_input phone"] },
  { name: "guest phone 21", calls: [guest(ip("g14"), { p_phone: "+91 90000 00001 00000" })], expected: ["PT400 invalid_input phone"] },
  { name: "guest bad email", calls: [guest(ip("g15"), { p_email: "nope" })], expected: ["PT400 invalid_input email"] },
  { name: "guest long heard_from", calls: [guest(ip("g16"), { p_heard_from: "x".repeat(101) })], expected: ["PT400 invalid_input heard_from"] },
  { name: "guest no date", calls: [guest(ip("g17"), { p_visit_date: null })], expected: ["PT400 invalid_input visit_date"] },
  { name: "guest past date", calls: [guest(ip("g18"), { p_visit_date: addDays(today, -1) })], expected: ["PT400 invalid_input visit_date"] },
  { name: "guest 367 days", calls: [guest(ip("g19"), { p_visit_date: addDays(today, 367) })], expected: ["PT400 invalid_input visit_date"] },
  { name: "guest no consent", calls: [guest(ip("g20"), { p_consent: false })], expected: ["PT400 invalid_input consent"] },
  { name: "guest null consent", calls: [guest(ip("g21"), { p_consent: null })], expected: ["PT400 invalid_input consent"] },
  {
    name: "guest rate limit: 6th in 10 minutes refused",
    calls: Array.from({ length: 6 }, () => guest(ip("rate"))),
    expected: ["ok:uuid", "ok:uuid", "ok:uuid", "ok:uuid", "ok:uuid", "PT429 rate_limited"],
  },
  {
    name: "invalid input does not use up the rate limit",
    calls: [...Array.from({ length: 5 }, () => guest(ip("rate2"), { p_phone: "x" })), guest(ip("rate2"))],
    expected: [...Array(5).fill("PT400 invalid_input phone"), "ok:uuid"],
  },
  { name: "contact ok with email", calls: [contact(ip("c1"))], expected: ["ok:uuid"] },
  { name: "contact ok with phone", calls: [contact(ip("c2"), { p_email: null, p_phone: "+91 90000 00002" })], expected: ["ok:uuid"] },
  { name: "contact neither phone nor email", calls: [contact(ip("c3"), { p_email: null })], expected: ["PT400 invalid_input phone_or_email"] },
  { name: "contact blank both", calls: [contact(ip("c4"), { p_email: " ", p_phone: "" })], expected: ["PT400 invalid_input phone_or_email"] },
  { name: "contact message 1000", calls: [contact(ip("c5"), { p_message: "m".repeat(1000) })], expected: ["ok:uuid"] },
  { name: "contact message 1001", calls: [contact(ip("c6"), { p_message: "m".repeat(1001) })], expected: ["PT400 invalid_input message"] },
  { name: "contact empty message", calls: [contact(ip("c7"), { p_message: "" })], expected: ["PT400 invalid_input message"] },
  { name: "contact bad phone checked before the either-or rule", calls: [contact(ip("c8"), { p_email: null, p_phone: "abc" })], expected: ["PT400 invalid_input phone"] },
  { name: "contact no consent", calls: [contact(ip("c9"), { p_consent: false })], expected: ["PT400 invalid_input consent"] },
  { name: "contact wrong gate", calls: [contact(ip("c10"), { p_gate_secret: "nope" })], expected: ["PT403 gate_rejected"] },
  {
    name: "contact rate limit",
    calls: Array.from({ length: 6 }, () => contact(ip("crate"))),
    expected: ["ok:uuid", "ok:uuid", "ok:uuid", "ok:uuid", "ok:uuid", "PT429 rate_limited"],
  },
  { name: "rate limits are per form", calls: [guest(ip("crate"))], expected: ["ok:uuid"] },
  { name: "mark unknown row", calls: [mark()], expected: ["ok:false"] },
  { name: "mark bad status", calls: [mark({ p_status: "pending" })], expected: ["PT400 invalid_input status"] },
  { name: "mark bad form", calls: [mark({ p_form: "rsvp" })], expected: ["PT400 invalid_input form"] },
  { name: "mark wrong gate", calls: [mark({ p_gate_secret: "nope" })], expected: ["PT403 gate_rejected"] },
  { name: "mark an existing row", calls: [{ door: "guest_then_mark", args: { ip: ip("m1"), status: "failed" } }], expected: ["ok:true"] },

  // H7: submit_rsvp
  { name: "rsvp ok, member, party of 1", calls: [rsvp("r1")], expected: ["ok:uuid"] },
  { name: "rsvp ok, guest, party of 10", calls: [rsvp("r2", { p_attendee_type: "guest", p_party_size: 10 })], expected: ["ok:uuid"] },
  { name: "rsvp party of 0", calls: [rsvp("r3", { p_party_size: 0 })], expected: ["PT400 invalid_input party_size"] },
  { name: "rsvp party of 11", calls: [rsvp("r4", { p_party_size: 11 })], expected: ["PT400 invalid_input party_size"] },
  { name: "rsvp no party size", calls: [rsvp("r5", { p_party_size: null })], expected: ["PT400 invalid_input party_size"] },
  { name: "rsvp attendee type friend", calls: [rsvp("r6", { p_attendee_type: "friend" })], expected: ["PT400 invalid_input attendee_type"] },
  { name: "rsvp no attendee type", calls: [rsvp("r7", { p_attendee_type: null })], expected: ["PT400 invalid_input attendee_type"] },
  { name: "rsvp attendee checked before party size", calls: [rsvp("r8", { p_attendee_type: "x", p_party_size: 0 })], expected: ["PT400 invalid_input attendee_type"] },
  { name: "rsvp party size checked before consent", calls: [rsvp("r9", { p_party_size: 0, p_consent: false })], expected: ["PT400 invalid_input party_size"] },
  { name: "rsvp no consent", calls: [rsvp("r10", { p_consent: false })], expected: ["PT400 invalid_input consent"] },
  { name: "rsvp missing phone", calls: [rsvp("r11", { p_phone: null })], expected: ["PT400 invalid_input phone"] },
  { name: "rsvp bad email", calls: [rsvp("r12", { p_email: "nope" })], expected: ["PT400 invalid_input email"] },
  { name: "rsvp name 101", calls: [rsvp("r13", { p_full_name: "a".repeat(101) })], expected: ["PT400 invalid_input full_name"] },
  { name: "rsvp unknown meeting", calls: [rsvp("r14", { p_meeting_number: 12345 })], expected: ["PT400 invalid_input meeting_number"] },
  { name: "rsvp draft meeting", calls: [rsvp("r15", { p_meeting_number: 98 })], expected: ["PT400 invalid_input meeting_number"] },
  { name: "rsvp draft milestone", calls: [rsvp("r16", { p_meeting_number: 101 })], expected: ["PT400 invalid_input meeting_number"] },
  { name: "rsvp closed once the meeting has started", calls: [rsvp("r17", { p_meeting_number: 99 })], expected: ["PT400 rsvp_closed meeting_number"] },
  { name: "rsvp closed after the meeting", calls: [rsvp("r18", { p_meeting_number: 90 })], expected: ["PT400 rsvp_closed meeting_number"] },
  { name: "rsvp inputs checked before closed", calls: [rsvp("r19", { p_meeting_number: 99, p_phone: "x" })], expected: ["PT400 invalid_input phone"] },
  { name: "rsvp wrong gate", calls: [rsvp("r20", { p_gate_secret: "nope", p_party_size: 0 })], expected: ["PT403 gate_rejected"] },
  {
    name: "rsvp rate limit: 6th in 10 minutes refused",
    calls: Array.from({ length: 6 }, () => rsvp("rrate")),
    expected: [...Array(5).fill("ok:uuid"), "PT429 rate_limited"],
  },
  {
    name: "closed RSVPs do not use up the rate limit",
    calls: [...Array.from({ length: 5 }, () => rsvp("rrate2", { p_meeting_number: 99 })), rsvp("rrate2")],
    expected: [...Array(5).fill("PT400 rsvp_closed meeting_number"), "ok:uuid"],
  },

  // H7: submit_guestbook_entry
  { name: "wish ok", calls: [wish("w1")], expected: ["ok:uuid"] },
  { name: "wish Tamil, emoji and line breaks", calls: [wish("w2", { p_display_name: "கவியா 🎤", p_message: "வாழ்த்துகள்!\n🎉", p_relation: "Guest" })], expected: ["ok:uuid"] },
  { name: "wish 300 emoji", calls: [wish("w3", { p_message: "🎉".repeat(300) })], expected: ["ok:uuid"] },
  { name: "wish 301", calls: [wish("w4", { p_message: "a".repeat(301) })], expected: ["PT400 invalid_input message"] },
  { name: "wish blank", calls: [wish("w5", { p_message: "   " })], expected: ["PT400 invalid_input message"] },
  { name: "wish no name", calls: [wish("w6", { p_display_name: "" })], expected: ["PT400 invalid_input display_name"] },
  { name: "wish name 101", calls: [wish("w7", { p_display_name: "a".repeat(101) })], expected: ["PT400 invalid_input display_name"] },
  { name: "wish relation 101", calls: [wish("w8", { p_relation: "r".repeat(101) })], expected: ["PT400 invalid_input relation"] },
  { name: "wish wrong gate", calls: [wish("w9", { p_gate_secret: "nope" })], expected: ["PT403 gate_rejected"] },
  {
    name: "wish rate limit: 31st in 10 minutes refused",
    calls: Array.from({ length: 31 }, () => wish("wrate")),
    expected: [...Array(30).fill("ok:uuid"), "PT429 rate_limited"],
  },
  { name: "rate limits are per form (guestbook vs rsvp)", calls: [rsvp("wrate")], expected: ["ok:uuid"] },

  // H7: public_guestbook and public_celebration
  { name: "guestbook lists only approved wishes, newest first, no contact fields", calls: [book(20, 0)], expected: [ALL_APPROVED] },
  { name: "guestbook limit and offset", calls: [book(2, 1)], expected: [listed(w2, w6)] },
  { name: "guestbook limit below 1 becomes 1", calls: [book(0, 0)], expected: [listed(w3)] },
  { name: "guestbook negative offset becomes 0", calls: [book(1, -5)], expected: [listed(w3)] },
  { name: "guestbook limit above 100 becomes 100", calls: [book(500, 0)], expected: [ALL_APPROVED] },
  { name: "guestbook past the end is empty", calls: [book(20, 40)], expected: ["ok:[]"] },
  { name: "a new wish is pending and not listed", calls: [wish("w10"), book(20, 0)], expected: ["ok:uuid", ALL_APPROVED] },
  { name: "celebration: next published milestone, public chief guests only, masked", calls: [{ door: "public_celebration", args: {} }], expected: [CELEBRATION] },

  // Wave 2: the read doors behind /meetings, /journey, /new-to-toastmasters, /wall-of-fame, /testimonials and /excom
  { name: "meetings: published only, newest first, no agenda or recap", calls: [read("public_meetings")], expected: [PUBLISHED_MEETINGS] },
  {
    name: "meeting: one published meeting with agenda and recap",
    calls: [read("public_meeting", 90)],
    expected: [okJson([{ ...pastRow, agenda: [], recap: null, chief_guests: PAST_GUESTS }])],
  },
  { name: "meeting: a draft is not found", calls: [read("public_meeting", 98)], expected: ["ok:[]"] },
  { name: "meeting: an unknown number is not found", calls: [read("public_meeting", 12345)], expected: ["ok:[]"] },
  {
    name: "awards: published awards and vote winners of public people only, each once; no meeting number for a draft meeting",
    calls: [read("public_awards")],
    expected: [AWARDS],
  },
  { name: "milestones: published only, oldest first, photo only with consent", calls: [read("public_milestones")], expected: [MILESTONES] },
  { name: "faqs: published only, in order", calls: [read("public_faqs")], expected: [FAQS] },
  {
    name: "excom: public people only, newest term first, phone, email and photo only with their switches",
    calls: [read("public_excom")],
    expected: [EXCOM],
  },
  {
    name: "testimonials: consented and published quotes of public people only, in order",
    calls: [read("public_testimonials")],
    expected: [TESTIMONIALS],
  },
  {
    name: "photos for a meeting: consented, published, public-media only, with their kind",
    calls: [read("public_photos", 90)],
    expected: [okJson([PH.pub, PH.poster, PH.group, PH.winner].map((id) => photoRow(photoById(id), 90)))],
  },
  {
    name: "photos: all public photos in order",
    calls: [read("public_photos", null)],
    expected: [okJson([photoRow(SEED.photos[0], 90), photoRow(SEED.photos[3], null), ...[PH.poster, PH.group, PH.winner].map((id) => photoRow(photoById(id), 90))])],
  },
  { name: "photos for a meeting with none (its poster has no consent)", calls: [read("public_photos", 100)], expected: ["ok:[]"] },
  { name: "photos: an unpublished poster is not listed", calls: [read("public_photos", 99)], expected: ["ok:[]"] },
  { name: "photos: a draft meeting's poster is not listed", calls: [read("public_photos", 98)], expected: ["ok:[]"] },
  {
    name: "meeting: a poster without consent is not the meeting's poster",
    calls: [read("public_meeting", 100)],
    expected: [okJson([{ ...meetingRow(SEED.meetings[0]), agenda: [{ time: "4:00 PM", item: "Welcome" }], recap: null, chief_guests: OPEN_GUESTS }])],
  },
  {
    name: "meeting: an unpublished poster is not the meeting's poster",
    calls: [read("public_meeting", 99)],
    expected: [okJson([{ ...meetingRow(SEED.meetings[3]), agenda: [], recap: null, chief_guests: [] }])],
  },

  // Role board: public_meeting_roles
  {
    name: "meeting roles: the matched T360 meeting's roles, the site name only with consent, never the T360 name, the newest good sync",
    calls: [roles(100)],
    expected: [OPEN_MEETING_ROLES],
  },
  { name: "meeting roles: two T360 meetings on the meeting's India date give none", calls: [roles(90)], expected: ["ok:[]"] },
  { name: "meeting roles: two published meetings on one India date give none to either", calls: [roles(99), roles(97)], expected: ["ok:[]", "ok:[]"] },
  { name: "meeting roles: a draft meeting gives none", calls: [roles(98)], expected: ["ok:[]"] },
  { name: "meeting roles: an unknown number gives none", calls: [roles(12345)], expected: ["ok:[]"] },
  { name: "meeting roles: a meeting booked on the website gives none, even with a T360 meeting that day", calls: [roles(96)], expected: ["ok:[]"] },

  // Role booking on the website: public_meeting_slots
  {
    name: "meeting slots: every slot of a website-booked meeting, a name only with consent, Guest for a guest",
    calls: [slots(96)],
    expected: [
      okJson([
        slotRow(3, "Evaluator 1", "booked", null),
        slotRow(4, "Grammarian", "booked", "Guest"),
        slotRow(2, "Prepared Speaker 3", "booked", "Contract Guest A"),
        slotRow(1, "Timer", "open", null),
      ]),
    ],
  },
  { name: "meeting slots: a draft or T360 meeting gives none", calls: [slots(95), slots(100), slots(12345)], expected: ["ok:[]", "ok:[]", "ok:[]"] },

  // Meeting agenda: public_meeting_agenda
  {
    name: "meeting agenda: the plan and every slot with its details, a name only with consent, Guest for a guest",
    calls: [agenda(96)],
    expected: [
      okJson({
        number: 96,
        title: "Site Booked",
        theme: null,
        starts_at: at(240),
        ends_at: at(242),
        plan: SITE_PLAN,
        slots: [
          agendaSlot(3, "Evaluator 1", "booked", null),
          agendaSlot(4, "Grammarian", "booked", "Guest"),
          agendaSlot(2, "Prepared Speaker 3", "booked", "Contract Guest A", { speech_title: "Contract Speech", pathways_level: 3, minutes_min: 5, minutes_max: 7 }),
          agendaSlot(1, "Timer", "open", null),
        ],
      }),
    ],
  },
  { name: "meeting agenda: a draft, T360 or unknown meeting gives none", calls: [agenda(95), agenda(100), agenda(12345)], expected: ["ok:null", "ok:null", "ok:null"] },

  // Visitor stats: record_site_visit
  { name: "visit: a page view is recorded", calls: [visit("1")], expected: ["ok:true"] },
  {
    name: "visit: a conversion needs only kind and code",
    calls: [visit("1", { p_kind: "rsvp", p_path: null, p_referrer_host: null, p_source: null, p_utm_source: null, p_utm_medium: null, p_utm_campaign: null, p_device: null, p_country: null, p_ip_code: null })],
    expected: ["ok:true"],
  },
  { name: "visit: wrong gate", calls: [visit("2", { p_gate_secret: "wrong" })], expected: ["PT403 gate_rejected"] },
  { name: "visit: unknown kind", calls: [visit("2", { p_kind: "click" })], expected: ["PT400 invalid_input kind"] },
  { name: "visit: a raw IP is not a visitor code", calls: [visit("2", { p_visitor_code: "203.0.113.7" })], expected: ["PT400 invalid_input visitor_code"] },
  { name: "visit: a view needs a path", calls: [visit("2", { p_path: null })], expected: ["PT400 invalid_input path"] },
  { name: "visit: no query string in the path", calls: [visit("2", { p_path: "/visit?email=a@b.test" })], expected: ["PT400 invalid_input path"] },
  { name: "visit: path over 300", calls: [visit("2", { p_path: `/${"p".repeat(300)}` })], expected: ["PT400 invalid_input path"] },
  { name: "visit: referrer is a host only", calls: [visit("2", { p_referrer_host: "https://google.com/" })], expected: ["PT400 invalid_input referrer_host"] },
  { name: "visit: unknown source", calls: [visit("2", { p_source: "twitter" })], expected: ["PT400 invalid_input source"] },
  { name: "visit: utm over 100", calls: [visit("2", { p_utm_campaign: "c".repeat(101) })], expected: ["PT400 invalid_input utm"] },
  { name: "visit: utm with a control character", calls: [visit("2", { p_utm_medium: "a\tb" })], expected: ["PT400 invalid_input utm"] },
  { name: "visit: unknown device", calls: [visit("2", { p_device: "watch" })], expected: ["PT400 invalid_input device"] },
  { name: "visit: country is two capital letters", calls: [visit("2", { p_country: "in" })], expected: ["PT400 invalid_input country"] },
  { name: "visit: a view needs an IP code", calls: [visit("2", { p_ip_code: null })], expected: ["PT400 invalid_input ip_code"] },
  { name: "visit: a raw IP is not an IP code", calls: [visit("2", { p_ip_code: "203.0.113.7" })], expected: ["PT400 invalid_input ip_code"] },
  {
    name: "visit: the 601st page view in an hour from one IP code is refused, whatever the visitor code",
    calls: Array.from({ length: 601 }, (_, i) => visit("4", { p_visitor_code: (0x4000 + i).toString(16).padStart(32, "0") })),
    expected: [...Array(600).fill("ok:true"), "PT429 rate_limited"],
  },
  {
    name: "visit: the 121st page view in an hour is refused; conversions are not limited",
    calls: [...Array.from({ length: 121 }, () => visit("3")), visit("3", { p_kind: "contact", p_path: null })],
    expected: [...Array(120).fill("ok:true"), "PT429 rate_limited", "ok:true"],
  },

  // Weekly emails: the stop link
  {
    name: "stop link: a known token turns the emails off, and says so again on a second click",
    calls: [{ door: "weekly_emails_stop", args: { p_token: STOP_TOKEN } }, { door: "weekly_emails_stop", args: { p_token: STOP_TOKEN } }],
    expected: ["ok:true", "ok:true"],
  },
  {
    name: "stop link: an unknown, malformed or missing token changes nothing",
    calls: [
      { door: "weekly_emails_stop", args: { p_token: "f".repeat(64) } },
      { door: "weekly_emails_stop", args: { p_token: STOP_TOKEN.toUpperCase() } },
      { door: "weekly_emails_stop", args: { p_token: "not-a-token" } },
      { door: "weekly_emails_stop", args: { p_token: null } },
    ],
    expected: ["ok:false", "ok:false", "ok:false", "ok:false"],
  },
  // Guest invites
  {
    name: "guest: an invite code nobody has, or a malformed one, is ignored and the guest is saved; the opt-in is optional",
    calls: [
      guest(ip("inv1"), { p_invite_code: "0".repeat(16), p_email_opt_in: true }),
      guest(ip("inv2"), { p_invite_code: "<b>x</b>", p_email_opt_in: false, p_email: "inv2@example.com" }),
      guest(ip("inv3"), { p_invite_code: null, p_email_opt_in: null }),
    ],
    expected: ["ok:uuid", "ok:uuid", "ok:uuid"],
  },
  {
    name: "guest stop link: an unknown, malformed or missing token changes nothing",
    calls: [
      { door: "guest_emails_stop", args: { p_token: "f".repeat(64) } },
      { door: "guest_emails_stop", args: { p_token: "not-a-token" } },
      { door: "guest_emails_stop", args: { p_token: null } },
    ],
    expected: ["ok:false", "ok:false", "ok:false"],
  },
];

// The fake -----------------------------------------------------------------

async function runFake(backend: DoorsBackend, call: Call): Promise<Outcome> {
  try {
    switch (call.door) {
      case "submit_guest_registration":
        await backend.submitGuestRegistration(call.args as never);
        return "ok:uuid";
      case "submit_contact_message":
        await backend.submitContactMessage(call.args as never);
        return "ok:uuid";
      case "mark_alert_status":
        return `ok:${await backend.markAlertStatus(call.args as never)}`;
      case "guest_then_mark": {
        const id = await backend.submitGuestRegistration(guest(String(call.args.ip)).args as never);
        const found = await backend.markAlertStatus({
          p_gate_secret: GATE,
          p_form: "guest_registration",
          p_id: id,
          p_status: call.args.status as "failed",
        });
        return `ok:${found}`;
      }
      case "submit_rsvp":
        await backend.submitRsvp(call.args as never);
        return "ok:uuid";
      case "submit_guestbook_entry":
        await backend.submitGuestbookEntry(call.args as never);
        return "ok:uuid";
      case "public_guestbook":
        return okJson(await backend.publicGuestbook(call.args.p_limit, call.args.p_offset));
      case "public_celebration":
        return okJson(await backend.publicCelebration());
      case "read":
        return okJson(await runFakeRead(backend, call.args.fn, call.args.arg ?? null));
      case "meeting_roles":
        return okJson((await backend.publicMeetingRoles(call.args.p_number)).toSorted((a, b) => (a.role_name < b.role_name ? -1 : a.role_name > b.role_name ? 1 : 0)));
      case "meeting_slots":
        return okJson(await backend.publicMeetingSlots(call.args.p_number));
      case "meeting_agenda":
        return okJson(await backend.publicMeetingAgenda(call.args.p_number));
      case "record_site_visit":
        return `ok:${await backend.recordSiteVisit(call.args as never)}`;
      case "weekly_emails_stop":
        return `ok:${await backend.weeklyEmailsStop(call.args.p_token)}`;
      case "guest_emails_stop":
        return `ok:${await backend.guestEmailsStop(call.args.p_token)}`;
    }
  } catch (error) {
    if (error instanceof DoorError) return [error.code, error.reason, error.detail].filter(Boolean).join(" ");
    throw error;
  }
}

async function runFakeRead(backend: DoorsBackend, fn: ReadDoor, arg: number | null): Promise<unknown> {
  switch (fn) {
    case "public_meetings":
      return backend.publicMeetings();
    case "public_meeting": {
      const row = await backend.publicMeeting(arg ?? 0);
      return row ? [row] : [];
    }
    case "public_awards":
      return backend.publicAwards();
    case "public_milestones":
      return backend.publicMilestones();
    case "public_faqs":
      return backend.publicFaqs();
    case "public_excom":
      return backend.publicExcom();
    case "public_testimonials":
      return backend.publicTestimonials();
    case "public_photos":
      return backend.publicPhotos(arg);
  }
}

describe("fake adapter follows the door contract (F13)", () => {
  const backend = new FakeFormsBackend({ store: new FakeStore(null, SEED), gateSecret: GATE });
  for (const c of CASES) {
    it(c.name, async () => {
      const got: Outcome[] = [];
      for (const call of c.calls) got.push(normalise(await runFake(backend, call)));
      expect(got).toEqual(c.expected);
    });
  }

  it("refuses everything with gate_not_configured when no gate secret is set", async () => {
    const unconfigured = new FakeFormsBackend({ store: new FakeStore(), gateSecret: null });
    expect(await runFake(unconfigured, guest(ip("nc")))).toBe("PT403 gate_not_configured");
    expect(await runFake(unconfigured, mark())).toBe("PT403 gate_not_configured");
  });
});

// The real doors in SQL -------------------------------------------------------

const PG = {
  host: process.env.PTC_CONTRACT_PGHOST ?? "127.0.0.1",
  port: process.env.PTC_CONTRACT_PGPORT ?? "54329",
  user: process.env.PTC_CONTRACT_PGUSER ?? "postgres",
};
const DB = `ptc_forms_contract_${RUN}`;
const pgEnv = { ...process.env, PGHOST: PG.host, PGPORT: PG.port, PGUSER: PG.user };

function pgReachable(): boolean {
  const r = spawnSync("psql", ["-X", "-At", "-d", "postgres", "-c", "select 1"], { env: pgEnv, encoding: "utf8", timeout: 5000 });
  return r.status === 0 && r.stdout.trim() === "1";
}

const reachable = pgReachable();
if (!reachable) {
  console.warn(`[contract] SKIPPED: no Postgres at ${PG.host}:${PG.port}; the SQL half of F13 did not run.`);
}

function psql(db: string, args: string[]): string {
  const r = spawnSync("psql", ["-X", "-q", "-v", "ON_ERROR_STOP=1", "-d", db, ...args], { env: pgEnv, encoding: "utf8" });
  if (r.status !== 0) throw new Error(`psql failed: ${r.stderr}`);
  return `${r.stdout}\n${r.stderr}`;
}

function lit(value: Value, key: string): string {
  if (value === null) return "null";
  if (typeof value === "boolean" || typeof value === "number") return String(value);
  const quoted = `'${value.replace(/'/g, "''")}'`;
  if (key === "p_visit_date") return `${quoted}::date`;
  if (key === "p_id") return `${quoted}::uuid`;
  return quoted;
}

function sqlFor(call: Call, tag: string): string {
  const report = (expr: string) => `raise notice 'RESULT|${tag}|ok:%', ${expr};`;
  let body: string;
  if (call.door === "guest_then_mark") {
    const g = guest(String(call.args.ip)).args;
    const gArgs = Object.entries(g).map(([k, v]) => `${k} => ${lit(v, k)}`).join(", ");
    body = `v_id := public.submit_guest_registration(${gArgs});
      v_found := public.mark_alert_status('${GATE}', 'guest_registration', v_id, ${lit(String(call.args.status), "")});
      ${report("v_found::text")}`;
  } else if (call.door === "public_guestbook") {
    body = report(`(select coalesce(jsonb_agg(to_jsonb(g) - 'ord' order by g.ord), '[]'::jsonb)::text
      from public.public_guestbook(${call.args.p_limit}, ${call.args.p_offset}) with ordinality
        as g(id, display_name, message, relation, created_at, ord))`);
  } else if (call.door === "public_celebration") {
    body = report("coalesce(public.public_celebration()::text, 'null')");
  } else if (call.door === "meeting_roles") {
    body = report(`(select coalesce(jsonb_agg(to_jsonb(g) order by g.role_name), '[]'::jsonb)::text
      from public.public_meeting_roles(${call.args.p_number}) as g)`);
  } else if (call.door === "meeting_slots") {
    body = report(`(select coalesce(jsonb_agg(to_jsonb(g) - 'ordinality' order by g.ordinality), '[]'::jsonb)::text
      from public.public_meeting_slots(${call.args.p_number}) with ordinality as g)`);
  } else if (call.door === "meeting_agenda") {
    body = report(`coalesce(public.public_meeting_agenda(${call.args.p_number})::text, 'null')`);
  } else if (call.door === "read") {
    const arg = call.args.fn === "public_meeting" || call.args.fn === "public_photos" ? (call.args.arg ?? "null") : "";
    body = report(`(select coalesce(jsonb_agg(to_jsonb(g) - 'ordinality' order by g.ordinality), '[]'::jsonb)::text
      from public.${call.args.fn}(${arg}) with ordinality as g)`);
  } else {
    const args = Object.entries(call.args).map(([k, v]) => `${k} => ${lit(v, k)}`).join(", ");
    const expr = call.door === "mark_alert_status" || call.door === "record_site_visit" || call.door === "weekly_emails_stop" || call.door === "guest_emails_stop" ? `public.${call.door}(${args})::text` : `case when public.${call.door}(${args}) is not null then 'uuid' end`;
    body = report(expr);
  }
  return `do $$ declare v_id uuid; v_found boolean; st text; msg text; det text; begin
    ${body}
  exception when others then
    get stacked diagnostics st = returned_sqlstate, msg = message_text, det = pg_exception_detail;
    raise notice 'RESULT|${tag}|% % %', st, msg, coalesce(det, '');
  end $$;`;
}

const q = (v: unknown) => (v === null ? "null" : typeof v === "string" ? `'${v.replace(/'/g, "''")}'` : String(v));

/** The SEED rows as SQL, run as the owner before the doors are called as anon. */
function seedSql(): string {
  const rows = (table: string, list: Record<string, unknown>[]) =>
    list.map((r) => `insert into public.${table} (${Object.keys(r).join(", ")}) values (${Object.values(r).map(q).join(", ")});`).join("\n");
  return [
    rows("meetings", SEED.meetings.map((m) => ({ ...m, agenda: JSON.stringify(m.agenda), ...("agenda_plan" in m ? { agenda_plan: JSON.stringify(m.agenda_plan) } : {}) }))),
    rows("people", SEED.people),
    rows("meeting_guests", SEED.meeting_guests),
    rows("guestbook_entries", SEED.guestbook_entries),
    rows("photos", SEED.photos),
    rows("awards", SEED.awards),
    rows("vote_winners", SEED.vote_winners),
    rows("milestones", SEED.milestones),
    rows("faqs", SEED.faqs),
    rows("officer_terms", SEED.officer_terms),
    rows("testimonials", SEED.testimonials),
    rows("t360_meetings", SEED.t360_meetings),
    rows("meeting_roles", SEED.meeting_roles),
    rows("meeting_role_slots", SEED.meeting_role_slots),
    ...SEED.email_tokens.map((t) => `update private.email_tokens set token = ${q(t.token)} where person_id = ${q(t.person_id)};`),
    // The id is generated; the log's schema is the migration's choice, so look it up.
    ...SEED.t360_sync_runs.map(
      (r) => `do $s$ begin execute format('insert into %I.t360_sync_runs (ran_at, outcome, meetings, roles, error_code) values (%L, %L, %s, %s, %L)',
        case when to_regclass('public.t360_sync_runs') is not null then 'public' else 'private' end,
        ${q(r.ran_at)}, ${q(r.outcome)}, ${r.meetings}, ${r.roles}, ${q(r.error_code)}); end $s$;`,
    ),
  ].join("\n");
}

describe.skipIf(!reachable)("fake matches the real doors in SQL (F13)", () => {
  const outcomes = new Map<string, Outcome>();

  beforeAll(() => {
    const repo = process.cwd();
    const tests = join(repo, "supabase/tests");
    const migrations = join(repo, "supabase/migrations");
    psql("postgres", ["-c", `drop database if exists ${DB} with (force)`, "-c", `create database ${DB}`]);
    try {
      psql(DB, ["-1", "-f", join(tests, "shim.sql")]);
      for (const file of readdirSync(migrations).filter((f) => f.endsWith(".sql")).sort()) {
        psql(DB, ["-1", "-c", "set role ptc_migrator", "-c", "set ptc.allow_missing_cron = 'on'", "-f", join(migrations, file)]);
      }
      psql(DB, [
        "-c",
        `insert into private.app_secrets (name, secret_hash) values ('form_gate', encode(sha256(convert_to('${GATE}', 'UTF8')), 'hex'))`,
      ]);
      psql(DB, ["-1", "-c", seedSql()]);
    } catch (error) {
      psql("postgres", ["-c", `drop database if exists ${DB} with (force)`]);
      throw error;
    }
    const run = spawnSync("psql", ["-X", "-q", "-v", "ON_ERROR_STOP=1", "-d", DB], {
      env: pgEnv,
      input: [
        "set client_min_messages = notice;",
        "set role anon;",
        ...CASES.flatMap((c, i) => c.calls.map((call, j) => sqlFor(call, `sql${i}.${j}`))),
      ].join("\n"),
      encoding: "utf8",
    });
    psql("postgres", ["-c", `drop database if exists ${DB} with (force)`]);
    for (const line of run.stderr.split("\n")) {
      const m = /NOTICE:\s+RESULT\|sql([\d.]+)\|(.*)$/.exec(line);
      if (m) outcomes.set(m[1], m[2].trim());
    }
  }, 120_000);

  CASES.forEach((c, i) => {
    it(c.name, () => {
      const got = c.calls.map((_, j) => normalise(outcomes.get(`${i}.${j}`) ?? "missing"));
      expect(got).toEqual(c.expected);
    });
  });
});
