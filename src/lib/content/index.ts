/**
 * Content getters. Pages read content only through these functions, so a
 * later slice can swap the seed for the database without touching pages.
 */
import { celebration, homeTestimonials, meetings, siteSettings } from "@/content/seed";
import { parseIsoUtc } from "@/lib/datetime";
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

export async function getCelebration(): Promise<Celebration> {
  return celebration;
}
