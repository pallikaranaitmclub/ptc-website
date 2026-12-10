/**
 * Content getters for the club pages (Wave 2): meetings and recaps, the wall
 * of fame, the journey, FAQs and the ExCom. Each reads a database read door
 * through the backend (src/lib/forms/reader.ts), caches for at most a minute
 * with a tag that admin saves refresh (src/lib/content/cache.ts), and falls
 * back to the seed only when there is no backend, the read fails, or the
 * database has nothing yet. Consent masking happens in the read doors; these
 * functions never see a field the door did not return.
 */
import { cacheLife, cacheTag } from "next/cache";
import { faqs as seedFaqs, meetings as seedMeetings, milestones as seedMilestones } from "@/content/seed";
import type { AwardDoorRow, ExcomDoorRow, FaqDoorRow, MeetingDetailDoorRow, MilestoneDoorRow } from "@/lib/forms/backend/types";
import { parseIsoUtc } from "@/lib/datetime";
import { CONTENT_TAGS, PUBLIC_CACHE_LIFE } from "./cache";
import { photoFromDoor, type GalleryPhoto } from "./gallery";
import { leaderMessagesFrom } from "./celebration";
import { getMeetings, meetingFromDoor } from "./index";
import { OFFICER_ROLES } from "./officer-roles";
import { readDoor } from "./read";
import type { Award, AwardCategory, Faq, Meeting, MeetingAgendaRow, MeetingDetail, Milestone, Officer, OfficerTerm, Testimonial, Testimonials } from "./types";

// Meetings -------------------------------------------------------------------

export const MEETINGS_PER_PAGE = 20;
export const MAX_PAGE = 500;

/** "?page=2" -> 2. Anything else, including 0 or junk, is page 1. */
export function parsePage(value: string | string[] | undefined): number {
  const v = Array.isArray(value) ? value[0] : value;
  if (!v || !/^\d{1,4}$/.test(v)) return 1;
  return Math.min(Math.max(Number(v), 1), MAX_PAGE);
}

export type MeetingsPage = {
  /** Not ended yet, soonest first. */
  upcoming: Meeting[];
  /** Ended, newest first, one page of them. */
  past: Meeting[];
  page: number;
  /** At least 1. */
  pageCount: number;
  pastTotal: number;
};

/** Splits published meetings into upcoming (soonest first) and one page of past ones (newest first). */
export function meetingsPage(list: readonly Meeting[], now: Date, page: number, perPage = MEETINGS_PER_PAGE): MeetingsPage {
  const t = now.getTime();
  const start = (m: Meeting) => parseIsoUtc(m.startsAt).getTime();
  const upcoming = list.filter((m) => parseIsoUtc(m.endsAt).getTime() > t).sort((a, b) => start(a) - start(b));
  const pastAll = list.filter((m) => parseIsoUtc(m.endsAt).getTime() <= t).sort((a, b) => start(b) - start(a));
  const pageCount = Math.max(1, Math.ceil(pastAll.length / perPage));
  return {
    upcoming,
    past: pastAll.slice((page - 1) * perPage, page * perPage),
    page,
    pageCount,
    pastTotal: pastAll.length,
  };
}

/** The agenda as stored (jsonb): rows with an item; time and who are optional free text. */
export function agendaFromDoor(value: unknown): MeetingAgendaRow[] {
  if (!Array.isArray(value)) return [];
  const text = (v: unknown) => (typeof v === "string" ? v.trim() : "");
  return value.flatMap((r) => {
    if (typeof r !== "object" || r === null) return [];
    const o = r as Record<string, unknown>;
    const row = { time: text(o.time), item: text(o.item), who: text(o.who) };
    return row.item ? [row] : [];
  });
}

export function meetingDetailFromDoor(row: MeetingDetailDoorRow): MeetingDetail {
  return {
    ...meetingFromDoor(row),
    title: row.title,
    venueOverride: row.venue_override,
    agenda: agendaFromDoor(row.agenda),
    recap: row.recap?.trim() ? row.recap : null,
    leaderMessages: leaderMessagesFrom(row.chief_guests ?? []),
  };
}

/**
 * One published meeting for its recap page, from public_meeting(). null for an
 * unknown or draft number. The seed's meetings are used only while the
 * database has no meetings at all (as on /meetings).
 */
export async function getMeetingDetail(number: number): Promise<MeetingDetail | null> {
  "use cache";
  cacheLife(PUBLIC_CACHE_LIFE);
  cacheTag(CONTENT_TAGS.meetings, CONTENT_TAGS.photos);
  const row = await readDoor("meeting", (r) => r.publicMeeting(number));
  if (row) return meetingDetailFromDoor(row);
  const all = await readDoor("meetings", (r) => r.publicMeetings());
  if (all && all.length > 0) return null;
  const seed = seedMeetings.find((m) => m.number === number);
  return seed ? { ...seed, title: `Meeting #${seed.number}`, venueOverride: null, agenda: [], recap: null, leaderMessages: [] } : null;
}

/** The meetings just before and after this one in time, among published meetings. */
export function neighbours(list: readonly Meeting[], number: number): { previous: Meeting | null; next: Meeting | null } {
  const sorted = [...list].sort((a, b) => parseIsoUtc(a.startsAt).getTime() - parseIsoUtc(b.startsAt).getTime());
  const i = sorted.findIndex((m) => m.number === number);
  if (i < 0) return { previous: null, next: null };
  return { previous: sorted[i - 1] ?? null, next: sorted[i + 1] ?? null };
}

/**
 * The label and link of a meeting in lists. Only the meeting whose number is
 * the celebration's is the 100th Milestone Meeting (linked to /100); any other
 * meeting of kind milestone is a plain milestone meeting with its own page.
 */
export function meetingBadge(meeting: Pick<Meeting, "number" | "kind">, celebrationNumber: number): { label: string; href: string; isCelebration: boolean } {
  if (meeting.number === celebrationNumber) return { label: "100th Milestone Meeting", href: "/100", isCelebration: true };
  const label = meeting.kind === "milestone" ? "Milestone meeting" : meeting.kind === "contest" ? "Contest" : "Club meeting";
  return { label, href: `/meetings/${meeting.number}`, isCelebration: false };
}

/** A published meeting's public photos (public_photos), every kind. Empty when none or unknown. */
export async function getMeetingPhotos(number: number): Promise<GalleryPhoto[]> {
  "use cache";
  cacheLife(PUBLIC_CACHE_LIFE);
  cacheTag(CONTENT_TAGS.photos, CONTENT_TAGS.meetings);
  const rows = await readDoor("photos", (r) => r.publicPhotos(number));
  return (rows ?? []).flatMap((r) => photoFromDoor(r) ?? []);
}

/** Numbers of the published meetings (or the seed's), for generateStaticParams. */
export async function getMeetingNumbers(): Promise<number[]> {
  return (await getMeetings()).map((m) => m.number);
}

// Awards ---------------------------------------------------------------------

export const AWARD_GROUPS: readonly { category: AwardCategory; type: string; label: string; empty: string }[] = [
  { category: "meeting_award", type: "meeting", label: "Meeting awards", empty: "No meeting awards are listed yet." },
  { category: "contest", type: "contest", label: "Contests", empty: "No contest results are listed yet." },
  { category: "pathways", type: "pathways", label: "Pathways", empty: "No Pathways achievements are listed yet." },
];

/** "?type=contest" -> the contest group; anything else means every group. */
export function parseAwardType(value: string | string[] | undefined): AwardCategory | null {
  const v = Array.isArray(value) ? value[0] : value;
  return AWARD_GROUPS.find((g) => g.type === v)?.category ?? null;
}

export function awardFromDoor(row: AwardDoorRow): Award {
  return {
    id: row.id,
    personName: row.full_name,
    category: row.category,
    title: row.title,
    awardedOn: row.awarded_on.slice(0, 10),
    meetingNumber: row.meeting_number,
  };
}

/** Newest first, then by title, as the door orders them. */
export function sortAwards(list: readonly Award[]): Award[] {
  return [...list].sort((a, b) => (a.awardedOn < b.awardedOn ? 1 : a.awardedOn > b.awardedOn ? -1 : a.title.localeCompare(b.title)));
}

/** Published awards of people who agreed to be shown (public_awards). The seed has none, so no data means the empty states. */
export async function getAwards(): Promise<Award[]> {
  "use cache";
  cacheLife(PUBLIC_CACHE_LIFE);
  cacheTag(CONTENT_TAGS.awards, CONTENT_TAGS.people, CONTENT_TAGS.meetings);
  const rows = await readDoor("awards", (r) => r.publicAwards());
  return sortAwards((rows ?? []).map(awardFromDoor));
}

// Journey --------------------------------------------------------------------

export function milestoneFromDoor(row: MilestoneDoorRow): Milestone {
  return {
    id: row.id,
    date: row.happened_on.slice(0, 10),
    title: row.title,
    body: row.body?.trim() ? row.body : null,
    kind: row.kind,
    meetingNumber: row.meeting_number,
  };
}

/** Published milestones, oldest first (public_milestones), or the seed while there are none. */
export async function getMilestones(): Promise<Milestone[]> {
  "use cache";
  cacheLife(PUBLIC_CACHE_LIFE);
  cacheTag(CONTENT_TAGS.milestones, CONTENT_TAGS.meetings);
  const rows = await readDoor("milestones", (r) => r.publicMilestones());
  if (!rows || rows.length === 0) return seedMilestones;
  return rows.map(milestoneFromDoor);
}

export type JourneyEntry = Milestone & { href: string | null; linkLabel: string | null };

/** Oldest first. A milestone without a confirmed date sits by its meeting number among the others. */
function byDateThenMeeting(a: Milestone, b: Milestone): number {
  if (a.date !== null && b.date !== null) return a.date < b.date ? -1 : a.date > b.date ? 1 : 0;
  if (a.meetingNumber !== null && b.meetingNumber !== null) return a.meetingNumber - b.meetingNumber;
  if (a.date === b.date) return 0;
  return a.date === null ? 1 : -1;
}

/**
 * Adds a link to each milestone: /100 for the 100th Milestone Meeting, the
 * recap page for a published meeting, otherwise none.
 */
export function journeyEntries(list: readonly Milestone[], publishedNumbers: readonly number[], celebrationNumber: number): JourneyEntry[] {
  return [...list]
    .sort(byDateThenMeeting)
    .map((m) => {
      if (m.meetingNumber !== null && m.meetingNumber === celebrationNumber) {
        return { ...m, href: "/100", linkLabel: "See the 100th Milestone Meeting page" };
      }
      if (m.meetingNumber !== null && publishedNumbers.includes(m.meetingNumber)) {
        return { ...m, href: `/meetings/${m.meetingNumber}`, linkLabel: `See Meeting #${m.meetingNumber}` };
      }
      return { ...m, href: null, linkLabel: null };
    });
}

// FAQs -----------------------------------------------------------------------

export function faqFromDoor(row: FaqDoorRow): Faq {
  return { id: row.id, question: row.question, answer: row.answer, isPlaceholder: false };
}

/** Published FAQs in their order (public_faqs), or the seed (two answers and marked placeholders) while there are none. */
export async function getFaqs(): Promise<Faq[]> {
  "use cache";
  cacheLife(PUBLIC_CACHE_LIFE);
  cacheTag(CONTENT_TAGS.faqs);
  const rows = await readDoor("faqs", (r) => r.publicFaqs());
  if (!rows || rows.length === 0) return seedFaqs;
  return rows.map(faqFromDoor);
}

// ExCom ----------------------------------------------------------------------

export { OFFICER_ROLES };

const ROLE_ALIASES: Record<string, (typeof OFFICER_ROLES)[number]> = {
  vpe: "Vice President Education",
  vpm: "Vice President Membership",
  vppr: "Vice President Public Relations",
  saa: "Sergeant at Arms",
  "sergeant-at-arms": "Sergeant at Arms",
  ipp: "Immediate Past President",
};

/** The position of a role in the standard order; other roles come after. */
export function roleRank(role: string): number {
  const key = role.trim().toLowerCase().replace(/\s+/g, " ");
  const named = OFFICER_ROLES.findIndex((r) => r.toLowerCase() === key);
  if (named >= 0) return named;
  const alias = ROLE_ALIASES[key.replace(/[.\s]/g, "")] ?? ROLE_ALIASES[key];
  return alias ? OFFICER_ROLES.indexOf(alias) : OFFICER_ROLES.length;
}

/** Groups the door's rows by term, newest term first, officers in the standard order. */
export function excomTerms(rows: readonly ExcomDoorRow[]): OfficerTerm[] {
  const terms = new Map<string, Officer[]>();
  for (const r of rows) {
    const list = terms.get(r.term_label) ?? [];
    list.push({ role: r.role, name: r.full_name, photoPath: r.photo_path, phone: r.phone, email: r.email, sortOrder: r.sort_order, note: r.note?.trim() || null });
    terms.set(r.term_label, list);
  }
  return [...terms.entries()]
    .sort(([a], [b]) => (a < b ? 1 : a > b ? -1 : 0))
    .map(([termLabel, officers]) => ({
      termLabel,
      officers: officers.sort((a, b) => roleRank(a.role) - roleRank(b.role) || a.sortOrder - b.sortOrder || a.role.localeCompare(b.role)),
    }));
}

/**
 * The photo for "A message from our President": the photo of the person who
 * holds President in the newest term public_excom returns, so it is there only
 * when that person agreed to be shown and to their photo. Never an older
 * term's President or another officer. It must also be the person named with
 * the message (presidentName, from Settings): the door's newest term is only
 * the newest with someone shown, so it can be last year's term or a
 * President-elect's. null when there is none; the message then shows alone.
 */
export function presidentPortrait(
  terms: readonly OfficerTerm[],
  clubName: string,
  presidentName: string | null | undefined,
): { photoPath: string; alt: string } | null {
  const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, " ");
  const president = terms[0]?.officers.find((o) => roleRank(o.role) === 0);
  if (!president?.photoPath?.startsWith("public-media/")) return null;
  if (!presidentName || norm(presidentName) === "" || norm(president.name) !== norm(presidentName)) return null;
  return { photoPath: president.photoPath, alt: `${president.name}, President of ${clubName}` };
}

/**
 * Adds, under each member quote, the officer role the person holds in the
 * newest term public_excom returns (matched by name, as presidentPortrait
 * does). Older terms never count. Placeholders are returned unchanged.
 */
export function testimonialRoles(testimonials: Testimonials, terms: readonly OfficerTerm[]): Testimonials {
  if (testimonials.isPlaceholder) return testimonials;
  const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, " ");
  const officers = terms[0]?.officers ?? [];
  return {
    ...testimonials,
    items: testimonials.items.map((item) => ({
      ...item,
      role: officers.find((o) => norm(o.name) === norm(item.name))?.role.trim() ?? null,
    })),
  };
}

/** The line under a quote's name: the ExCom role, then the club's own line, joined by a dot; null when neither. */
export function testimonialLine(item: Pick<Testimonial, "role" | "byline">): string | null {
  const parts = [item.role, item.byline].map((p) => p?.trim()).filter((p): p is string => !!p);
  return parts.length > 0 ? parts.join(" · ") : null;
}

/** Officer terms of people who agreed to be shown (public_excom). The seed has none, so no data shows the contact fallback. */
export async function getExcom(): Promise<OfficerTerm[]> {
  "use cache";
  cacheLife(PUBLIC_CACHE_LIFE);
  cacheTag(CONTENT_TAGS.excom, CONTENT_TAGS.people);
  const rows = await readDoor("excom", (r) => r.publicExcom());
  return excomTerms(rows ?? []);
}
