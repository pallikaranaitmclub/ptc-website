import { celebrationVenue } from "@/lib/content/celebration";
import type { Celebration, SiteSettings } from "@/lib/content/types";
import { formatInIndia } from "@/lib/datetime";
import { buildEventIcs } from "@/lib/forms/visit-dates";

/** Path of the celebration share image (src/app/100/opengraph-image.tsx). */
export const CELEBRATION_IMAGE_PATH = "/100/opengraph-image";

/** "2026-12-13T10:30:00.000Z" -> "2026-12-13T16:00:00+05:30". India has no daylight saving. */
export function toIndiaOffset(iso: string): string {
  const shifted = new Date(Date.parse(iso) + 330 * 60_000).toISOString();
  return `${shifted.slice(0, 19)}+05:30`;
}

export function buildCelebrationIcs(c: Celebration, settings: SiteSettings, stamp: Date): string {
  const venue = celebrationVenue(c, settings);
  return buildEventIcs({
    uid: `meeting-${c.meeting.number}@pallikaranai-toastmasters-club`,
    prodName: settings.club.name,
    summary: `${c.title}, ${settings.club.name}`,
    location: venue.address ? `${venue.name}, ${venue.address}` : venue.name,
    description: `The ${c.title} of ${settings.club.name} runs ${formatInIndia(c.startsAt, "time", c.endsAt)} India time.`,
    start: new Date(c.startsAt),
    end: new Date(c.endsAt),
    stamp,
  });
}

/** schema.org Event for the celebration, from approved facts only. */
export function celebrationEventJsonLd(c: Celebration, settings: SiteSettings, origin: string) {
  const { club, venue } = settings;
  const place = c.venueOverride
    ? { "@type": "Place", name: c.venueOverride }
    : {
        "@type": "Place",
        name: venue.name,
        address: {
          "@type": "PostalAddress",
          streetAddress: venue.streetAddress,
          addressLocality: `${venue.locality}, ${venue.city}`,
          postalCode: venue.postalCode,
          addressCountry: venue.country,
        },
      };
  return {
    "@context": "https://schema.org",
    "@type": "Event",
    name: c.title,
    description: `${club.name} celebrates its ${c.title} on ${formatInIndia(c.startsAt, "date")}, ${formatInIndia(c.startsAt, "time", c.endsAt)} India time. Members and guests are welcome.`,
    startDate: toIndiaOffset(c.startsAt),
    endDate: toIndiaOffset(c.endsAt),
    eventStatus: "https://schema.org/EventScheduled",
    eventAttendanceMode: "https://schema.org/OfflineEventAttendanceMode",
    url: `${origin}${c.path}`,
    image: [`${origin}${CELEBRATION_IMAGE_PATH}`],
    location: place,
    // The same @id as the club's Organization (src/lib/jsonld.ts ORGANIZATION_ID).
    organizer: { "@type": "Organization", "@id": `${origin}/#organization`, name: club.name, url: `${origin}/` },
  };
}

/** Alt text of the celebration share image; it holds the same words as the image. */
export const CELEBRATION_IMAGE_ALT = "100th Milestone Meeting, Sunday 13 December 2026, Pallikaranai Toastmasters Club";
