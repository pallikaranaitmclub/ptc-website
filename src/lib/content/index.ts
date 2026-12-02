/**
 * Content getters. Pages read content only through these functions, so a
 * later slice can swap the seed for the database without touching pages.
 */
import { celebration, homeTestimonials, meetings, siteSettings } from "@/content/seed";
import { parseIsoUtc } from "@/lib/datetime";
import { formLog } from "@/lib/forms/log";
import { publicReader } from "@/lib/forms/reader";
import { celebrationFromReader } from "./celebration";
import type { Celebration, Meeting, SiteSettings, Testimonials } from "./types";

export type { Celebration, Meeting, SiteSettings, Testimonial, Testimonials } from "./types";

/** The earliest meeting that has not ended at `now`, or null if there is none. */
export function pickNextMeeting(list: readonly Meeting[], now: Date): Meeting | null {
  const upcoming = list
    .filter((m) => parseIsoUtc(m.endsAt).getTime() > now.getTime())
    .sort((a, b) => parseIsoUtc(a.startsAt).getTime() - parseIsoUtc(b.startsAt).getTime());
  return upcoming[0] ?? null;
}

export async function getSiteSettings(): Promise<SiteSettings> {
  return siteSettings;
}

export async function getNextMeeting(now: Date = new Date()): Promise<Meeting | null> {
  return pickNextMeeting(meetings, now);
}

export async function getHomeTestimonials(): Promise<Testimonials> {
  return homeTestimonials;
}

/**
 * The milestone meeting from the database (public_celebration), else the seed.
 * Pages cache this ("use cache"); the RSVP action reads it per request, so the
 * number it sends is the one the database holds, never one from the request.
 */
export async function getCelebration(): Promise<Celebration> {
  return celebrationFromReader(publicReader(), celebration, formLog);
}
