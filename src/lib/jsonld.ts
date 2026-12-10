import { toIndiaOffset } from "@/lib/celebration/seo";
import type { Faq, MeetingDetail, SiteSettings } from "@/lib/content/types";
import { formatInIndia } from "@/lib/datetime";

/** The club's @id, so the website and every event point to one Organization. */
export const ORGANIZATION_ID = (origin: string) => `${origin.replace(/\/$/, "")}/#organization`;

/** Tamil Nadu: the state of the club's city, Chennai. */
const CLUB_REGION = "Tamil Nadu";

/** Where members come from: the club's neighbourhood and the areas around it in south Chennai. */
const AREAS_SERVED = ["Chennai", "Pallikaranai", "Velachery", "Medavakkam", "Sholinganallur", "Old Mahabalipuram Road (OMR)"];

/** schema.org Organization for the club, built only from approved settings. */
export function organizationJsonLd(settings: SiteSettings, url: string) {
  const { club, venue, schedule, contact, links, social } = settings;
  const sameAs = [social.facebook, social.instagram, social.linkedin, social.youtube].filter((u): u is string => !!u);
  return {
    "@context": "https://schema.org",
    "@type": "Organization",
    "@id": ORGANIZATION_ID(url),
    name: club.name,
    alternateName: ["Toastmasters Pallikaranai", "Pallikaranai Toastmasters", "PTC"],
    url,
    slogan: "Where Leaders Are Made",
    description: `${club.name} is a public speaking and leadership club in ${venue.locality}, ${venue.city}, part of Toastmasters International District ${club.district}. It meets every ${schedule.weekday}, ${schedule.startTime} to ${schedule.endTime} (${schedule.timeZoneLabel}), at ${venue.name}. Guests are welcome; please arrive by ${schedule.arriveBy}.`,
    foundingDate: club.charteredOn,
    identifier: { "@type": "PropertyValue", name: "Toastmasters club number", value: club.number },
    knowsAbout: ["Public speaking", "Leadership", "Communication skills", "Impromptu speaking", "Speech evaluation"],
    address: {
      "@type": "PostalAddress",
      streetAddress: venue.streetAddress,
      addressLocality: `${venue.locality}, ${venue.city}`,
      addressRegion: CLUB_REGION,
      postalCode: venue.postalCode,
      addressCountry: venue.country,
    },
    areaServed: AREAS_SERVED.map((name) => ({ "@type": "Place", name })),
    ...(sameAs.length > 0 ? { sameAs } : {}),
    ...(contact.isPlaceholder ? {} : { telephone: `+${contact.phoneDigits}` }),
    parentOrganization: { "@type": "Organization", name: "Toastmasters International", url: links.toastmasters },
  };
}

/** schema.org WebSite for the club's site, published by the club's Organization. */
export function websiteJsonLd(settings: SiteSettings, origin: string) {
  const base = origin.replace(/\/$/, "");
  return {
    "@context": "https://schema.org",
    "@type": "WebSite",
    "@id": `${base}/#website`,
    name: settings.club.name,
    alternateName: "Toastmasters Pallikaranai",
    url: `${base}/`,
    inLanguage: "en-IN",
    publisher: { "@id": ORGANIZATION_ID(base) },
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
    organizer: { "@type": "Organization", "@id": ORGANIZATION_ID(origin), name: club.name, url: `${origin}/` },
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
