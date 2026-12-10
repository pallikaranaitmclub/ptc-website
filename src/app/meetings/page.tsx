import type { Metadata } from "next";
import { cacheLife, cacheTag } from "next/cache";
import Image from "next/image";
import Link from "next/link";
import { PageHero } from "@/components/club/PageHero";
import { VisitInvite } from "@/components/club/VisitInvite";
import { cardClass, emptyClass, h2Class, linkClass } from "@/components/club/styles";
import { buttonClasses } from "@/components/ui/Button";
import { Section } from "@/components/ui/Section";
import { getCelebration, getMeetings, getSiteSettings } from "@/lib/content";
import { CONTENT_TAGS, PUBLIC_CACHE_LIFE } from "@/lib/content/cache";
import { meetingBadge, meetingsPage, parsePage, type MeetingsPage } from "@/lib/content/club";
import type { Meeting } from "@/lib/content/types";
import { formatInIndia } from "@/lib/datetime";
import { pageMetadata } from "@/lib/page-metadata";
import { serverNow } from "@/lib/test-clock";

// The past list depends on ?page=, so this page renders per request (it also
// works without JavaScript, as /guestbook does); the meetings are cached for a minute.
export const instant = false;

const title = "Toastmasters meetings in Chennai";
const description =
  "Upcoming and past meetings of Pallikaranai Toastmasters Club in Chennai. We meet every Sunday, 4:00 PM to 6:00 PM, and guests are welcome.";

export const metadata: Metadata = pageMetadata({ title, description, path: "/meetings" });

/** Upcoming and one page of past meetings, worked out at most once a minute. */
async function loadPage(page: number): Promise<MeetingsPage & { celebrationNumber: number }> {
  "use cache";
  cacheLife(PUBLIC_CACHE_LIFE);
  cacheTag(CONTENT_TAGS.meetings, CONTENT_TAGS.people, CONTENT_TAGS.photos);
  const [meetings, celebration] = await Promise.all([getMeetings(), getCelebration()]);
  return { ...meetingsPage(meetings, serverNow(), page), celebrationNumber: celebration.meeting.number };
}

/** District 229's own events page, opened in the same tab. */
const DISTRICT_EVENTS_URL = "https://district229.org/events";

const pageHref = (page: number) => (page <= 1 ? "/meetings#past-title" : `/meetings?page=${page}#past-title`);

export default async function MeetingsPage({ searchParams }: PageProps<"/meetings">) {
  const page = parsePage((await searchParams).page);
  const [data, settings] = await Promise.all([loadPage(page), getSiteSettings()]);
  const { schedule } = settings;

  return (
    <>
      <PageHero id="meetings-title" eyebrow={`Every ${schedule.weekday} · ${schedule.startTime} to ${schedule.endTime}`} title="Meetings">
        <p>See what is coming up, and catch up on the meetings you missed. Guests are welcome at every meeting.</p>
      </PageHero>

      <Section labelledBy="upcoming-title">
        <h2 id="upcoming-title" className={h2Class}>
          Upcoming
        </h2>
        {data.upcoming.length === 0 ? (
          <div className={`mt-8 ${emptyClass}`}>
            <p>
              The next meeting will be listed here soon. We meet every {schedule.weekday}, {schedule.startTime} to {schedule.endTime}.
            </p>
            <p className="mt-2">
              <Link href="/visit" className={linkClass}>
                Visit as a guest
              </Link>
            </p>
          </div>
        ) : (
          <ul className="mt-8 grid gap-4 md:grid-cols-2" aria-label="Upcoming meetings">
            {data.upcoming.map((m) => (
              <UpcomingCard key={m.number} meeting={m} celebrationNumber={data.celebrationNumber} />
            ))}
          </ul>
        )}
        <p className="mt-8">
          Toastmasters events across our district are listed by District 229:{" "}
          <a href={DISTRICT_EVENTS_URL} className={linkClass}>
            District 229 events
          </a>
          .
        </p>
      </Section>

      <Section labelledBy="past-title" tone="fair">
        <h2 id="past-title" className={h2Class}>
          {page > 1 ? `Past meetings, page ${page}` : "Past meetings"}
        </h2>
        <PastList data={data} />
      </Section>

      <VisitInvite settings={settings} />
    </>
  );
}

function UpcomingCard({ meeting, celebrationNumber }: { meeting: Meeting; celebrationNumber: number }) {
  const badge = meetingBadge(meeting, celebrationNumber);
  return (
    <li className={`${cardClass} flex flex-col`}>
      <div className="flex items-start gap-4">
        {meeting.poster && (
          // A consented, published poster only (public_meetings); a fixed 4:5 frame, so nothing moves while it loads.
          <div className="relative aspect-[4/5] w-24 shrink-0 overflow-hidden rounded-button border border-cool-gray bg-fair-gray md:w-28" data-testid="upcoming-poster">
            <Image src={meeting.poster.src} alt={meeting.poster.alt} fill sizes="(min-width: 768px) 112px, 96px" className="object-contain" />
          </div>
        )}
        <div>
          <p className="font-heading text-small font-semibold tracking-wide text-true-maroon uppercase">
            {badge.label}
          </p>
          <h3 className="mt-2 text-h3 font-semibold text-loyal-blue md:text-h3-lg">
            <Link href={badge.href} className="underline-offset-4 hover:underline">
              Meeting #{meeting.number}
            </Link>
          </h3>
          <p className="mt-2 font-semibold">
            <time dateTime={meeting.startsAt}>{formatInIndia(meeting.startsAt, "date")}</time>
          </p>
          <p>{formatInIndia(meeting.startsAt, "time", meeting.endsAt)}</p>
          <p className="mt-1 text-ink-soft">{meeting.theme ?? "Theme to be announced"}</p>
        </div>
      </div>
      <div className="mt-5 flex flex-1 items-end">
        <Link href="/visit" className={buttonClasses("primary", "w-full sm:w-auto")}>
          Visit as a guest
          <span className="sr-only">, Meeting #{meeting.number}</span>
        </Link>
      </div>
    </li>
  );
}

function PastList({ data }: { data: MeetingsPage }) {
  const { past, page, pageCount, pastTotal } = data;
  if (pastTotal === 0) {
    return (
      <div className={`mt-8 ${emptyClass} bg-white`}>
        <p>Recaps of past meetings will appear here after each meeting.</p>
      </div>
    );
  }
  if (past.length === 0) {
    return (
      <p className="mt-8">
        There are no more past meetings to show.{" "}
        <Link href="/meetings" className={linkClass}>
          Back to the newest meetings
        </Link>
        .
      </p>
    );
  }
  return (
    <>
      <ul className="mt-8 divide-y divide-cool-gray rounded-card border border-cool-gray bg-white" aria-label="Past meetings">
        {past.map((m) => (
          <li key={m.number} className="flex flex-col gap-1 p-4 sm:flex-row sm:items-center sm:justify-between sm:gap-6 md:px-6">
            <div>
              <Link href={`/meetings/${m.number}`} className={`${linkClass} font-heading`}>
                Meeting #{m.number}
              </Link>
              <p className="text-small text-ink-soft">
                <time dateTime={m.startsAt}>{formatInIndia(m.startsAt, "shortDate")}</time>
              </p>
            </div>
            <p className="sm:text-right">{m.theme ?? "No theme recorded"}</p>
          </li>
        ))}
      </ul>
      {pageCount > 1 && (
        <nav aria-label="Past meetings pages" className="mt-8 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-ink-soft">
            Page {page} of {pageCount}
          </p>
          <div className="flex flex-col gap-3 sm:flex-row">
            {page > 1 && (
              <Link href={pageHref(page - 1)} className={buttonClasses("secondary")}>
                Newer meetings
              </Link>
            )}
            {page < pageCount && (
              <Link href={pageHref(page + 1)} className={buttonClasses("secondary")}>
                Older meetings
              </Link>
            )}
          </div>
        </nav>
      )}
    </>
  );
}
