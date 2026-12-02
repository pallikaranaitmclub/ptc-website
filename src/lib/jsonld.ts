import { toIndiaOffset } from "@/lib/celebration/seo";
import type { Faq, MeetingDetail, SiteSettings } from "@/lib/content/types";
import { formatInIndia } from "@/lib/datetime";

/** schema.org Organization for the club, built only from approved settings. */
export function organizationJsonLd(settings: SiteSettings, url: string) {
  const { club, venue, schedule, contact, links } = settings;
  return {
    "@context": "https://schema.org",
    "@type": "Organization",
    name: club.name,
    url,
    slogan: "Where Leaders Are Made",
    description: `${club.name} meets every ${schedule.weekday}, ${schedule.startTime} to ${schedule.endTime} (${schedule.timeZoneLabel}), at ${venue.name}. Guests are welcome; please arrive by ${schedule.arriveBy}.`,
    foundingDate: club.charteredOn,
    address: {
      "@type": "PostalAddress",
      streetAddress: venue.streetAddress,
      addressLocality: `${venue.locality}, ${venue.city}`,
      postalCode: venue.postalCode,
      addressCountry: venue.country,
    },
    ...(contact.isPlaceholder ? {} : { telephone: `+${contact.phoneDigits}` }),
    parentOrganization: { "@type": "Organization", name: "Toastmasters International", url: links.toastmasters },
  };
}

/** Serialise for a <script type="application/ld+json">, escaping "<" as the Next.js JSON-LD guide advises. */
export function jsonLdScript(data: unknown): string {
  return JSON.stringify(data).replace(/</g, "\\u003c");
}

/** schema.org Event for an upcoming club meeting, from the published meeting and the approved settings only. */
export function meetingEventJsonLd(m: MeetingDetail, settings: SiteSettings, origin: string) {
  const { club, venue } = settings;
  const place = m.venueOverride
    ? { "@type": "Place", name: m.venueOverride }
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
    name: `${club.name}, Meeting #${m.number}`,
    description: `Meeting #${m.number} of ${club.name} on ${formatInIndia(m.startsAt, "date")}, ${formatInIndia(m.startsAt, "time", m.endsAt)} India time. ${
      m.theme ? `Theme: ${m.theme}. ` : ""
    }Guests are welcome.`,
    startDate: toIndiaOffset(m.startsAt),
    endDate: toIndiaOffset(m.endsAt),
    eventStatus: "https://schema.org/EventScheduled",
    eventAttendanceMode: "https://schema.org/OfflineEventAttendanceMode",
    url: `${origin}/meetings/${m.number}`,
    image: [`${origin}/opengraph-image`],
    location: place,
    organizer: { "@type": "Organization", name: club.name, url: `${origin}/` },
  };
}

/** schema.org FAQPage with the answered questions only; null when none is answered. */
export function faqPageJsonLd(faqs: readonly Faq[]) {
  const answered = faqs.filter((f) => !f.isPlaceholder && f.answer);
  if (answered.length === 0) return null;
  return {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: answered.map((f) => ({
      "@type": "Question",
      name: f.question,
      acceptedAnswer: { "@type": "Answer", text: f.answer },
    })),
  };
}
