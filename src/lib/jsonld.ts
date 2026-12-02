import type { SiteSettings } from "@/lib/content/types";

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
