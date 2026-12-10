/**
 * Content getters. Pages read content only through these functions. Each one
 * reads the database read doors through the backend (src/lib/forms/reader.ts)
 * and falls back to the seed only when there is no backend to read, the read
 * fails, or the database has nothing yet. Reads are cached for at most a
 * minute and tagged so admin saves refresh them (src/lib/content/cache.ts).
 */
import { cacheLife, cacheTag } from "next/cache";
import { celebration, homeTestimonials, meetings, siteSettings } from "@/content/seed";
import { parseIsoUtc } from "@/lib/datetime";
import type { MeetingDoorRow, TestimonialDoorRow } from "@/lib/forms/backend/types";
import { publicReader } from "@/lib/forms/reader";
import { formLog } from "@/lib/forms/log";
import { serverNow } from "@/lib/test-clock";
import { CONTENT_TAGS, PUBLIC_CACHE_LIFE } from "./cache";
import { celebrationFromReader, toIsoUtc } from "./celebration";
import { mediaUrl } from "./media";
import { readDoor } from "./read";
import { settingsFromRows } from "./settings";
import type { Celebration, Meeting, SiteSettings, Testimonials } from "./types";

export type { Celebration, Meeting, SiteSettings, Testimonial, Testimonials } from "./types";

/** The earliest meeting that has not ended at `now`, or null if there is none. */
export function pickNextMeeting(list: readonly Meeting[], now: Date): Meeting | null {
  const upcoming = list
    .filter((m) => parseIsoUtc(m.endsAt).getTime() > now.getTime())
    .sort((a, b) => parseIsoUtc(a.startsAt).getTime() - parseIsoUtc(b.startsAt).getTime());
  return upcoming[0] ?? null;
}

/** Meetings without an end time are taken to last two hours. */
const DEFAULT_LENGTH_MS = 2 * 60 * 60 * 1000;

export function meetingFromDoor(row: MeetingDoorRow, fake?: boolean): Meeting {
  const startsAt = toIsoUtc(row.starts_at);
  const endsAt = row.ends_at ? toIsoUtc(row.ends_at) : new Date(Date.parse(startsAt) + DEFAULT_LENGTH_MS).toISOString();
  const posterSrc = mediaUrl(row.poster_path ?? null, fake);
  const poster = posterSrc
    ? { src: posterSrc, alt: row.poster_alt_text?.trim() || `Poster for Meeting #${row.number} of Pallikaranai Toastmasters Club` }
    : null;
  return { number: row.number, kind: row.kind, startsAt, endsAt, theme: row.theme, poster };
}

export function testimonialsFromDoor(rows: readonly TestimonialDoorRow[]): Testimonials | null {
  if (rows.length === 0) return null;
  return {
    isPlaceholder: false,
    items: rows.map((r) => ({
      name: r.full_name,
      quote: r.quote,
      photoPath: r.photo_path?.startsWith("public-media/") ? r.photo_path : null,
      byline: r.byline?.trim() || null,
    })),
  };
}


export async function getSiteSettings(): Promise<SiteSettings> {
  "use cache";
  cacheLife(PUBLIC_CACHE_LIFE);
  cacheTag(CONTENT_TAGS.settings);
  const rows = await readDoor("settings", (r) => r.publicSettings());
  return rows ? settingsFromRows(rows, siteSettings) : siteSettings;
}

/** Published meetings from public_meetings(), or the seed when there are none to read. */
export async function getMeetings(): Promise<Meeting[]> {
  "use cache";
  cacheLife(PUBLIC_CACHE_LIFE);
  // The meeting's poster is a photo, so a photo save refreshes this too.
  cacheTag(CONTENT_TAGS.meetings, CONTENT_TAGS.photos);
  const rows = await readDoor("meetings", (r) => r.publicMeetings());
  if (!rows || rows.length === 0) return meetings;
  return rows.map((r) => meetingFromDoor(r));
}

export async function getNextMeeting(now: Date = serverNow()): Promise<Meeting | null> {
  return pickNextMeeting(await getMeetings(), now);
}

/** Member quotes for the home teaser and /testimonials: public_testimonials(), else the marked placeholders. */
export async function getHomeTestimonials(): Promise<Testimonials> {
  "use cache";
  cacheLife(PUBLIC_CACHE_LIFE);
  cacheTag(CONTENT_TAGS.testimonials, CONTENT_TAGS.people);
  const rows = await readDoor("testimonials", (r) => r.publicTestimonials());
  return (rows && testimonialsFromDoor(rows)) ?? homeTestimonials;
}

/**
 * The milestone meeting from the database (public_celebration), else the seed.
 * Not cached here: pages cache it ("use cache", tagged with meetings and
 * people), and the RSVP action reads it per request, so the number it sends
 * is the one the database holds, never one from the request.
 */
export async function getCelebration(): Promise<Celebration> {
  return celebrationFromReader(publicReader(), celebration, formLog);
}
