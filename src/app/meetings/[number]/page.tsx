import type { Metadata } from "next";
import { cacheLife, cacheTag } from "next/cache";
import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { LeaderMessages } from "@/components/club/LeaderMessages";
import { MeetingRecap, recapHasContent } from "@/components/club/MeetingRecap";
import { PageHero } from "@/components/club/PageHero";
import { RoleBoard } from "@/components/club/RoleBoard";
import { SiteRoleBoard, SiteRoleBoardLive } from "@/components/club/SiteRoleBoard";
import { VisitInvite } from "@/components/club/VisitInvite";
import { cardClass, h2Class, linkClass } from "@/components/club/styles";
import { ButtonLink, buttonClasses } from "@/components/ui/Button";
import { Section } from "@/components/ui/Section";
import { getCelebration, getMeetings, getSiteSettings } from "@/lib/content";
import { CONTENT_TAGS, PUBLIC_CACHE_LIFE } from "@/lib/content/cache";
import { getAwards, getMeetingDetail, getMeetingNumbers, getMeetingPhotos, meetingBadge, neighbours } from "@/lib/content/club";
import { recapPhotos, type NumberedPhoto, type RecapPhotos } from "@/lib/content/gallery";
import { getMeetingRecap } from "@/lib/content/recap";
import { getMeetingRoles, getMeetingSlots } from "@/lib/content/roles";
import type { Award, Meeting, MeetingDetail, SiteSettings } from "@/lib/content/types";
import { formatInIndia, parseIsoUtc } from "@/lib/datetime";
import { jsonLdScript, meetingEventJsonLd } from "@/lib/jsonld";
import { fullAddress, whatsappShareUrl } from "@/lib/links";
import { pageMetadata } from "@/lib/page-metadata";
import { awardsBeyondWinners } from "@/lib/recap/awards";
import type { MeetingRecap as Recap } from "@/lib/recap/types";
import { roleBoard, rolesShareUrl, syncedText, type RoleBoardView } from "@/lib/roles/board";
import type { BoardGroup } from "@/lib/roles/roles";
import { siteBoardGroups, type SlotDoorRow } from "@/lib/roles/site-booking";
import { siteUrl } from "@/lib/site";
import { serverNow } from "@/lib/test-clock";

/**
 * One meeting: the details for an upcoming one (with Event JSON-LD), the
 * recap for a past one. Unknown and draft numbers are not found (404).
 * An upcoming meeting matched to a T360 meeting shows the role board
 * (public_meeting_roles, src/components/club/RoleBoard.tsx).
 * Photos (public_photos: consented and published only): the poster beside
 * the details, group photos as the recap's lead, a Winners strip, then a
 * few moments, each opening in the album viewer (/gallery/<n>#photo-<i>).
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
  photos: RecapPhotos;
  photoCount: number;
  previous: Meeting | null;
  next: Meeting | null;
  upcoming: boolean;
  isCelebration: boolean;
  eventLd: string | null;
  roles: { board: RoleBoardView; synced: string; shareUrl: string } | null;
  /** A meeting booked on the website: its slots by group (the member's buttons are added per request). */
  siteRoles: { groups: BoardGroup<SlotDoorRow>[]; shareUrl: string } | null;
  /** A past meeting: winners, attendance, word of the day and roles (public_meeting_recap); null when there is nothing to show. */
  recap: Recap | null;
};

/** Everything the page shows for one meeting, cached for at most a minute. null when it is not a published meeting. */
async function loadRecap(number: number): Promise<RecapData | null> {
  "use cache";
  cacheLife(PUBLIC_CACHE_LIFE);
  cacheTag(CONTENT_TAGS.meetings, CONTENT_TAGS.awards, CONTENT_TAGS.people, CONTENT_TAGS.photos, CONTENT_TAGS.settings);
  const meeting = await getMeetingDetail(number);
  if (!meeting) return null;
  const now = serverNow();
  const upcoming = parseIsoUtc(meeting.endsAt).getTime() > now.getTime();
  const [settings, all, awards, photoList, celebration, roleRows, slotRows, recap] = await Promise.all([
    getSiteSettings(),
    getMeetings(),
    getAwards(),
    getMeetingPhotos(number),
    getCelebration(),
    // The board is only for meetings that are not over (spec AC7), so a recap never reads it.
    upcoming ? getMeetingRoles(number) : Promise.resolve([]),
    // Website booking: the slots of a meeting booked on the website (none for a T360 meeting).
    upcoming ? getMeetingSlots(number) : Promise.resolve([]),
    // The recap is for meetings that are over; the door gives null for any other.
    upcoming ? Promise.resolve(null) : getMeetingRecap(number),
  ]);
  const { previous, next } = neighbours(all, number);
  const board = roleBoard({ upcoming, rows: roleRows });
  const pageUrl = `${siteUrl()}/meetings/${meeting.number}`;
  return {
    meeting,
    settings,
    // The recap already shows the vote's winners; here only what it does not (public_awards has both).
    awards: awardsBeyondWinners(
      awards.filter((a) => a.meetingNumber === number),
      recap?.winners ?? [],
    ),
    photos: recapPhotos(photoList),
    photoCount: photoList.length,
    previous,
    next,
    upcoming,
    isCelebration: meetingBadge(meeting, celebration.meeting.number).isCelebration,
    eventLd: upcoming ? jsonLdScript(meetingEventJsonLd(meeting, settings, siteUrl())) : null,
    roles: board
      ? {
          board,
          synced: syncedText(board.lastSyncedAt, now),
          shareUrl: rolesShareUrl({ meeting, pageUrl, roles: board.roles }),
        }
      : null,
    siteRoles:
      slotRows.length > 0
        ? { groups: siteBoardGroups(slotRows), shareUrl: rolesShareUrl({ meeting, pageUrl, roles: slotRows, bookOn: "site" }) }
        : null,
    recap: recap && recapHasContent(recap) ? recap : null,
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
  const { meeting, settings, awards, photos, photoCount, previous, next, upcoming, isCelebration, eventLd, roles, siteRoles, recap } = data;
  const album = `/gallery/${meeting.number}`;
  const moments = photos.moments.slice(0, MOMENTS_ON_RECAP);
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
        <div className={photos.poster ? "mt-8 grid gap-8 md:grid-cols-[minmax(0,1fr)_16rem] md:items-start" : "mt-8"}>
          <dl className={`grid gap-6 sm:grid-cols-2 ${photos.poster ? "" : "lg:grid-cols-4"}`}>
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
          {photos.poster && (
            <figure className="w-full max-w-[18rem]" data-testid="meeting-poster">
              <a href={`${album}#photo-${photos.poster.viewerIndex}`} className="relative block aspect-[4/5] overflow-hidden rounded-card border border-cool-gray bg-fair-gray">
                <Image src={photos.poster.src} alt={photos.poster.alt} fill sizes="(min-width: 768px) 256px, min(288px, calc(100vw - 32px))" priority className="object-contain" />
                <span className="sr-only">, open larger</span>
              </a>
              <figcaption className="mt-2 text-small text-ink-soft">{photos.poster.caption ?? "Meeting poster"}</figcaption>
            </figure>
          )}
        </div>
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

      {recap && <MeetingRecap recap={recap} tone="fair" />}

      {siteRoles ? (
        <Suspense
          fallback={
            <SiteRoleBoard
              groups={siteRoles.groups}
              meetingNumber={meeting.number}
              startsAt={meeting.startsAt}
              shareUrl={siteRoles.shareUrl}
              agendaHref={`/meetings/${meeting.number}/agenda`}
              viewer={{ kind: "pending" }}
            />
          }
        >
          <SiteRoleBoardLive groups={siteRoles.groups} meetingNumber={meeting.number} startsAt={meeting.startsAt} shareUrl={siteRoles.shareUrl} agendaHref={`/meetings/${meeting.number}/agenda`} />
        </Suspense>
      ) : (
        roles && <RoleBoard board={roles.board} synced={roles.synced} shareUrl={roles.shareUrl} tone="fair" />
      )}

      {meeting.agenda.length > 0 && (
        <Section labelledBy="agenda-title" tone={roles || siteRoles || recap ? "white" : "fair"}>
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
            {upcoming ? "Photos" : "How it went"}
          </h2>
          {photos.groups.length > 0 && (
            <ul className="mt-6 grid gap-4 sm:grid-cols-2" aria-label="Group photos" data-testid="recap-group-photos">
              {photos.groups.map((p, i) => (
                <li key={p.id} className={i === 0 ? "sm:col-span-2" : undefined}>
                  <RecapFigure photo={p} album={album} ratio="aspect-[3/2]" sizes={i === 0 ? "(min-width: 1120px) 1088px, calc(100vw - 32px)" : "(min-width: 1120px) 536px, (min-width: 640px) 50vw, calc(100vw - 32px)"} eager={i === 0} />
                </li>
              ))}
            </ul>
          )}
          {meeting.recap && <p className="mt-6 max-w-3xl whitespace-pre-line">{meeting.recap}</p>}
          {photos.winners.length > 0 && (
            <>
              <h3 id="winners-title" className="mt-10 text-h3 font-semibold text-loyal-blue md:text-h3-lg">
                Winners
              </h3>
              <ul className="mt-4 grid grid-cols-2 gap-4 md:grid-cols-4" aria-labelledby="winners-title" data-testid="recap-winners">
                {photos.winners.map((p) => (
                  <li key={p.id}>
                    <RecapFigure photo={p} album={album} ratio="aspect-[4/5]" sizes="(min-width: 1120px) 260px, (min-width: 768px) 25vw, calc(50vw - 24px)" />
                  </li>
                ))}
              </ul>
            </>
          )}
          {moments.length > 0 && (
            <>
              <h3 id="moments-title" className="mt-10 text-h3 font-semibold text-loyal-blue md:text-h3-lg">
                Moments
              </h3>
              <ul className="mt-4 grid grid-cols-2 gap-3 md:grid-cols-3 md:gap-4" aria-labelledby="moments-title" data-testid="recap-moments">
                {moments.map((p) => (
                  <li key={p.id}>
                    <RecapFigure photo={p} album={album} ratio="aspect-[4/3]" sizes="(min-width: 1120px) 352px, (min-width: 768px) 33vw, calc(50vw - 22px)" />
                  </li>
                ))}
              </ul>
            </>
          )}
          {photoCount > 0 && (
            <p className="mt-8">
              <Link href={album} className={`${linkClass} inline-flex min-h-11 items-center`}>
                {photoCount === 1 ? "See the photo" : `See all ${photoCount} photos`}
              </Link>
            </p>
          )}
        </Section>
      )}

      <LeaderMessages messages={meeting.leaderMessages} tone="fair" />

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

/** How many moments the recap shows; the album has them all. */
const MOMENTS_ON_RECAP = 6;

/** One photo on the recap: a fixed frame (nothing shifts while it loads) that opens it in the album viewer, and its caption. */
function RecapFigure({ photo, album, ratio, sizes, eager = false }: { photo: NumberedPhoto; album: string; ratio: string; sizes: string; eager?: boolean }) {
  return (
    <figure>
      <a href={`${album}#photo-${photo.viewerIndex}`} className={`relative block ${ratio} overflow-hidden rounded-button bg-fair-gray`}>
        <Image src={photo.src} alt={photo.alt} fill sizes={sizes} loading={eager ? "eager" : "lazy"} className="object-cover" />
        <span className="sr-only">, open larger</span>
      </a>
      {photo.caption && <figcaption className="mt-2 text-small font-semibold text-ink">{photo.caption}</figcaption>}
    </figure>
  );
}
