import type { Metadata } from "next";
import { cacheLife, cacheTag } from "next/cache";
import Link from "next/link";
import { notFound } from "next/navigation";
import { PageHero } from "@/components/club/PageHero";
import { VisitInvite } from "@/components/club/VisitInvite";
import { cardClass, h2Class, linkClass } from "@/components/club/styles";
import { ButtonLink, buttonClasses } from "@/components/ui/Button";
import { Section } from "@/components/ui/Section";
import { getCelebration, getMeetings, getSiteSettings } from "@/lib/content";
import { CONTENT_TAGS, PUBLIC_CACHE_LIFE } from "@/lib/content/cache";
import { getAwards, getMeetingDetail, getMeetingNumbers, getMeetingPhotoCount, meetingBadge, neighbours } from "@/lib/content/club";
import type { Award, Meeting, MeetingDetail, SiteSettings } from "@/lib/content/types";
import { formatInIndia, parseIsoUtc } from "@/lib/datetime";
import { jsonLdScript, meetingEventJsonLd } from "@/lib/jsonld";
import { fullAddress, whatsappShareUrl } from "@/lib/links";
import { pageMetadata } from "@/lib/page-metadata";
import { siteUrl } from "@/lib/site";
import { serverNow } from "@/lib/test-clock";

/**
 * One meeting: the details for an upcoming one (with Event JSON-LD), the
 * recap for a past one. Unknown and draft numbers are not found (404).
 * Published meetings are prerendered; a meeting published later is rendered
 * on its first visit and then cached (generateStaticParams with Cache
 * Components: node_modules/next/dist/docs/01-app/03-api-reference/04-functions/generate-static-params.md).
 */
// A meeting published after the build is not in generateStaticParams; its first
// visit renders on request (blocking), which the root layout's client hooks need
// (node_modules/next/dist/docs/01-app/03-api-reference/03-file-conventions/02-route-segment-config/instant.md).
export const instant = false;

export async function generateStaticParams(): Promise<{ number: string }[]> {
  const numbers = await getMeetingNumbers();
  // Cache Components needs at least one param; a number that is never a meeting renders the 404.
  return numbers.length > 0 ? numbers.map((n) => ({ number: String(n) })) : [{ number: "0" }];
}

/** "105" -> 105; anything else (letters, leading zeros, huge numbers) is not a meeting number. */
function meetingNumber(raw: string): number | null {
  return /^[1-9]\d{0,5}$/.test(raw) ? Number(raw) : null;
}

type RecapData = {
  meeting: MeetingDetail;
  settings: SiteSettings;
  awards: Award[];
  photoCount: number;
  previous: Meeting | null;
  next: Meeting | null;
  upcoming: boolean;
  isCelebration: boolean;
  eventLd: string | null;
};

/** Everything the page shows for one meeting, cached for at most a minute. null when it is not a published meeting. */
async function loadRecap(number: number): Promise<RecapData | null> {
  "use cache";
  cacheLife(PUBLIC_CACHE_LIFE);
  cacheTag(CONTENT_TAGS.meetings, CONTENT_TAGS.awards, CONTENT_TAGS.people, CONTENT_TAGS.photos, CONTENT_TAGS.settings);
  const meeting = await getMeetingDetail(number);
  if (!meeting) return null;
  const [settings, all, awards, photoCount, celebration] = await Promise.all([
    getSiteSettings(),
    getMeetings(),
    getAwards(),
    getMeetingPhotoCount(number),
    getCelebration(),
  ]);
  const upcoming = parseIsoUtc(meeting.endsAt).getTime() > serverNow().getTime();
  const { previous, next } = neighbours(all, number);
  return {
    meeting,
    settings,
    awards: awards.filter((a) => a.meetingNumber === number),
    photoCount,
    previous,
    next,
    upcoming,
    isCelebration: meetingBadge(meeting, celebration.meeting.number).isCelebration,
    eventLd: upcoming ? jsonLdScript(meetingEventJsonLd(meeting, settings, siteUrl())) : null,
  };
}

export async function generateMetadata({ params }: PageProps<"/meetings/[number]">): Promise<Metadata> {
  const number = meetingNumber((await params).number);
  const data = number === null ? null : await loadRecap(number);
  if (!data) return { title: "Meeting not found", robots: { index: false } };
  const { meeting, upcoming } = data;
  const when = formatInIndia(meeting.startsAt, "date");
  const theme = meeting.theme ? ` Theme: ${meeting.theme}.` : "";
  return pageMetadata({
    title: upcoming ? `Meeting #${meeting.number}, ${formatInIndia(meeting.startsAt, "shortDate")}` : `Meeting #${meeting.number} recap`,
    description: upcoming
      ? `Meeting #${meeting.number} of Pallikaranai Toastmasters Club, ${when}, ${formatInIndia(meeting.startsAt, "time", meeting.endsAt)}.${theme} Guests are welcome.`
      : `What happened at Meeting #${meeting.number} of Pallikaranai Toastmasters Club on ${when}.${theme}`,
    path: `/meetings/${meeting.number}`,
  });
}

export default async function MeetingPage({ params }: PageProps<"/meetings/[number]">) {
  const number = meetingNumber((await params).number);
  const data = number === null ? null : await loadRecap(number);
  if (!data) notFound();
  const { meeting, settings, awards, photoCount, previous, next, upcoming, isCelebration, eventLd } = data;
  const venueName = meeting.venueOverride ?? settings.venue.name;
  const venueAddress = meeting.venueOverride ? null : fullAddress(settings.venue);
  const pageUrl = `${siteUrl()}/meetings/${meeting.number}`;
  const shareText = `${upcoming ? "Join us at" : "See"} Meeting #${meeting.number} of ${settings.club.name}: ${pageUrl}`;
  const hasTitle = meeting.title !== `Meeting #${meeting.number}`;

  return (
    <>
      {eventLd && <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: eventLd }} />}
      <PageHero id="meeting-title" eyebrow={upcoming ? "Upcoming meeting" : "Meeting recap"} title={`Meeting #${meeting.number}`}>
        {hasTitle && <p className="font-semibold">{meeting.title}</p>}
        <p>
          {formatInIndia(meeting.startsAt, "date")}, {formatInIndia(meeting.startsAt, "time", meeting.endsAt)}
        </p>
      </PageHero>

      <Section labelledBy="details-title">
        <h2 id="details-title" className={h2Class}>
          {upcoming ? "Meeting details" : "About this meeting"}
        </h2>
        <dl className="mt-8 grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <dt className="text-small font-semibold text-ink-soft">Date</dt>
            <dd className="font-semibold">
              <time dateTime={meeting.startsAt}>{formatInIndia(meeting.startsAt, "date")}</time>
            </dd>
          </div>
          <div>
            <dt className="text-small font-semibold text-ink-soft">Time ({settings.schedule.timeZoneLabel})</dt>
            <dd className="font-semibold">{formatInIndia(meeting.startsAt, "time", meeting.endsAt)}</dd>
          </div>
          <div>
            <dt className="text-small font-semibold text-ink-soft">Theme</dt>
            <dd className="font-semibold">{meeting.theme ?? (upcoming ? "Theme to be announced" : "No theme recorded")}</dd>
          </div>
          <div>
            <dt className="text-small font-semibold text-ink-soft">Venue</dt>
            <dd className="font-semibold">{venueName}</dd>
            {venueAddress && <dd className="text-small text-ink-soft">{venueAddress}</dd>}
          </div>
        </dl>
        {isCelebration && (
          <p className="mt-8">
            <Link href="/100" className={linkClass}>
              See the 100th Milestone Meeting page
            </Link>
          </p>
        )}
        {upcoming && (
          <div className="mt-8 flex flex-col gap-3 sm:flex-row sm:items-center">
            <ButtonLink href="/visit" variant="primary">
              Visit as a guest
            </ButtonLink>
            <p className="text-ink-soft">Please arrive by {settings.schedule.arriveBy}.</p>
          </div>
        )}
      </Section>

      {meeting.agenda.length > 0 && (
        <Section labelledBy="agenda-title" tone="fair">
          <h2 id="agenda-title" className={h2Class}>
            Agenda
          </h2>
          <ol className="mt-8 divide-y divide-cool-gray rounded-card border border-cool-gray bg-white">
            {meeting.agenda.map((row, i) => (
              <li key={i} className="grid gap-1 p-4 sm:grid-cols-[7rem_1fr] sm:gap-4 md:px-6">
                <span className="font-heading text-small font-semibold text-true-maroon">{row.time || " "}</span>
                <span>
                  <span className="block font-semibold">{row.item}</span>
                  {row.who && <span className="block text-ink-soft">{row.who}</span>}
                </span>
              </li>
            ))}
          </ol>
        </Section>
      )}

      {awards.length > 0 && (
        <Section labelledBy="awards-title">
          <h2 id="awards-title" className={h2Class}>
            Awards at this meeting
          </h2>
          <ul className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {awards.map((a) => (
              <li key={a.id} className={cardClass}>
                <p className="font-heading text-small font-semibold tracking-wide text-true-maroon uppercase">{a.title}</p>
                <p className="mt-2 font-heading text-h3 font-semibold text-loyal-blue">{a.personName}</p>
              </li>
            ))}
          </ul>
          <p className="mt-6">
            <Link href="/wall-of-fame" className={linkClass}>
              See the Wall of Fame
            </Link>
          </p>
        </Section>
      )}

      {(meeting.recap || photoCount > 0) && (
        <Section labelledBy="recap-title" tone={awards.length > 0 ? "fair" : "white"}>
          <h2 id="recap-title" className={h2Class}>
            How it went
          </h2>
          {meeting.recap && <p className="mt-6 max-w-3xl whitespace-pre-line">{meeting.recap}</p>}
          {photoCount > 0 && (
            <p className="mt-6">
              <Link href={`/gallery/${meeting.number}`} className={linkClass}>
                See {photoCount === 1 ? "the photo" : `${photoCount} photos`} from this meeting
              </Link>
            </p>
          )}
        </Section>
      )}

      <Section labelledBy="share-title">
        <h2 id="share-title" className="text-h3 font-semibold text-loyal-blue md:text-h3-lg">
          Share this meeting
        </h2>
        <a href={whatsappShareUrl(shareText)} className={buttonClasses("secondary", "mt-4")}>
          Share on WhatsApp
        </a>
        {(previous || next) && (
          <nav aria-label="Other meetings" className="mt-10 grid gap-3 border-t border-cool-gray pt-6 sm:grid-cols-2">
            {previous ? (
              <Link href={`/meetings/${previous.number}`} className={`${linkClass} inline-flex min-h-11 items-center`}>
                Previous: Meeting #{previous.number}, {formatInIndia(previous.startsAt, "shortDate")}
              </Link>
            ) : (
              <span />
            )}
            {next && (
              <Link href={`/meetings/${next.number}`} className={`${linkClass} inline-flex min-h-11 items-center sm:justify-end sm:text-right`}>
                Next: Meeting #{next.number}, {formatInIndia(next.startsAt, "shortDate")}
              </Link>
            )}
          </nav>
        )}
        <p className="mt-6">
          <Link href="/meetings" className={linkClass}>
            All meetings
          </Link>
        </p>
      </Section>

      <VisitInvite settings={settings} />
    </>
  );
}
