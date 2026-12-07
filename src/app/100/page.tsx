import type { Metadata } from "next";
import { cacheLife, cacheTag } from "next/cache";
import { CONTENT_TAGS, PUBLIC_CACHE_LIFE } from "@/lib/content/cache";
import { CelebrationView, type CelebrationViewData } from "@/components/celebration/CelebrationView";
import { CELEBRATION_IMAGE_ALT, celebrationEventJsonLd } from "@/lib/celebration/seo";
import { countdownAt, phaseAt } from "@/lib/celebration/state";
import { getCelebration, getSiteSettings } from "@/lib/content";
import { celebrationVenue } from "@/lib/content/celebration";
import { getWishPage } from "@/lib/content/wishes";
import { formatCalendarDate, formatInIndia } from "@/lib/datetime";
import { jsonLdScript } from "@/lib/jsonld";
import { directionsUrl, whatsappUrl } from "@/lib/links";
import { pageMetadata } from "@/lib/page-metadata";
import { siteUrl } from "@/lib/site";
import { serverNow } from "@/lib/test-clock";
import { sendRsvp } from "./actions";

// The whole page is prerendered and refreshed at most every minute; the
// browser also works out before, during or after with its own clock.
export const ensureStatic = "navigation";

const title = "100th Milestone Meeting";
const description =
  "Celebrate the 100th Milestone Meeting of Pallikaranai Toastmasters Club on Sunday, 13 December 2026, 4:00 PM to 6:00 PM, at Little Millennium Preschool, Pallikaranai, Chennai. RSVP and leave a wish.";

export const metadata: Metadata = pageMetadata({ title, description, path: "/100", shareImage: { base: "/100", alt: CELEBRATION_IMAGE_ALT } });

/** Everything time-dependent, worked out at most once a minute (expire keeps it under 5 minutes old). */
async function loadCelebration(): Promise<CelebrationViewData> {
  "use cache";
  cacheLife(PUBLIC_CACHE_LIFE);
  cacheTag(CONTENT_TAGS.meetings, CONTENT_TAGS.people, CONTENT_TAGS.guestbook, CONTENT_TAGS.settings);
  const now = serverNow().getTime();
  const [celebration, settings, latest] = await Promise.all([getCelebration(), getSiteSettings(), getWishPage(1, 6)]);
  const start = Date.parse(celebration.startsAt);
  const { schedule, contact, club } = settings;
  return {
    celebration,
    clubName: club.name,
    dateLabel: formatInIndia(celebration.startsAt, "date"),
    // a no-break space keeps "4:00 PM" on one line
    timeLabel: formatInIndia(celebration.startsAt, "time", celebration.endsAt).replace(/ (AM|PM)/g, "\u00a0$1"),
    charteredMonth: formatCalendarDate(club.charteredOn, "monthYear"),
    timeZoneLabel: schedule.timeZoneLabel,
    venue: celebrationVenue(celebration, settings),
    directionsUrl: directionsUrl(settings.venue),
    calendarHref: "/100/calendar",
    serverPhase: phaseAt(now, start, Date.parse(celebration.endsAt)),
    serverCountdown: countdownAt(now, start),
    wishes: latest?.wishes ?? null,
    schedule: { weekday: schedule.weekday, startTime: schedule.startTime, endTime: schedule.endTime, arriveBy: schedule.arriveBy },
    contact: { name: contact.name, phoneDigits: contact.whatsappDigits },
    whatsappUrl: whatsappUrl(contact.whatsappDigits, `Hi, I have a question about the ${celebration.title}.`),
  };
}

async function eventJsonLd(): Promise<string> {
  "use cache";
  cacheLife(PUBLIC_CACHE_LIFE);
  cacheTag(CONTENT_TAGS.meetings, CONTENT_TAGS.settings);
  const [celebration, settings] = await Promise.all([getCelebration(), getSiteSettings()]);
  return jsonLdScript(celebrationEventJsonLd(celebration, settings, siteUrl()));
}

export default async function CelebrationPage() {
  const [data, ld] = await Promise.all([loadCelebration(), eventJsonLd()]);
  const siteKey = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY ?? "";
  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: ld }} />
      <CelebrationView data={data} rsvp={{ action: sendRsvp, siteKey }} />
    </>
  );
}
