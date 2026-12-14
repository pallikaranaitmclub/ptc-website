import Image from "next/image";
import Link from "next/link";
import type { ReactNode } from "react";
import { FormPanel, type FormFrame } from "@/components/forms/FormPanel";
import { RsvpForm, type RsvpFormProps } from "@/components/forms/RsvpForm";
import { FormNotAvailable } from "@/components/forms/FormNotAvailable";
import { LeaderMessages } from "@/components/club/LeaderMessages";
import { WishList } from "@/components/guestbook/WishList";
import { buttonClasses, ButtonLink, ChatIcon } from "@/components/ui/Button";
import { Container, Eyebrow, Section } from "@/components/ui/Section";
import type { CelebrationPhase, Countdown as CountdownValue } from "@/lib/celebration/state";
import { announcementLine } from "@/lib/celebration/wording";
import type { NumberedPhoto } from "@/lib/content/gallery";
import type { Celebration, Wish } from "@/lib/content/types";
import { Countdown } from "./Countdown";
import { CalendarIcon, ClockIcon, PersonIcon, PinIcon } from "./icons";
import { PhaseSwitch } from "./PhaseSwitch";
import { TbaBadge } from "./Tba";

export type CelebrationViewData = {
  celebration: Celebration;
  clubName: string;
  dateLabel: string;
  /** The meeting's own start and end in India time, e.g. "3:45 PM to 6:00 PM". */
  timeLabel: string;
  /** The meeting's own end in India time, e.g. "6:00 PM". */
  endTimeLabel: string;
  /** e.g. "October 2024" */
  charteredMonth: string;
  timeZoneLabel: string;
  venue: { name: string; address: string };
  /** The "What to expect" line with the venue and the meeting's own times. */
  venueAndTime: string;
  directionsUrl: string;
  calendarHref: string;
  serverPhase: CelebrationPhase;
  serverCountdown: CountdownValue;
  /** Latest approved wishes; null when they cannot be read. */
  wishes: Wish[] | null;
  /** The meeting's public photos, numbered as the album viewer numbers them; empty until any are published. */
  photos: NumberedPhoto[];
  /** The weekly schedule, only for the "Join us on a Sunday" invitation. */
  schedule: { weekday: string; startTime: string; endTime: string };
  contact: { name: string; phoneDigits: string };
  whatsappUrl: string;
};

type Props = {
  data: CelebrationViewData;
  rsvp: { action: RsvpFormProps["action"]; siteKey: string };
};

const linkClass = "font-semibold text-loyal-blue underline underline-offset-4 hover:no-underline";

function Fact({ icon, children }: { icon: ReactNode; children: ReactNode }) {
  return (
    <li className="flex items-start gap-3">
      <span className="mt-1 shrink-0 text-happy-yellow">{icon}</span>
      <span>{children}</span>
    </li>
  );
}

export function CelebrationView({ data, rsvp }: Props) {
  const { celebration: c } = data;
  const switchProps = { startsAt: c.startsAt, endsAt: c.endsAt, serverPhase: data.serverPhase };
  return (
    <>
      <section aria-labelledby="celebration-title" className="bg-loyal-blue pt-14 pb-16 text-white md:pt-24 md:pb-24">
        <Container>
          <Eyebrow className="text-happy-yellow">Celebrating our 100th Milestone Meeting</Eyebrow>
          <h1 id="celebration-title" className="mt-4 text-[2.5rem] leading-[1.1] font-bold md:text-[4rem]">
            <span className="text-happy-yellow">100th</span> Milestone Meeting
          </h1>
          <ul className="mt-6 space-y-2 text-body md:text-h3-lg" aria-label="When and where">
            <Fact icon={<CalendarIcon />}>{data.dateLabel}</Fact>
            <Fact icon={<ClockIcon />}>
              {data.timeLabel} <span className="text-white/85">({data.timeZoneLabel})</span>
            </Fact>
            <Fact icon={<PinIcon />}>
              {data.venue.name}
              {data.venue.address && <span className="block text-small text-white/85 md:text-body">{data.venue.address}</span>}
            </Fact>
          </ul>
          <div className="mt-10">
            <PhaseSwitch
              {...switchProps}
              before={
                <div>
                  <p id="countdown-label" className="font-heading text-small font-semibold tracking-wide text-happy-yellow uppercase">
                    Starts in
                  </p>
                  <div className="mt-3">
                    <Countdown startsAt={c.startsAt} server={data.serverCountdown} labelledBy="countdown-label" />
                  </div>
                  <div className="mt-8 flex flex-col gap-3 sm:flex-row">
                    <a href="#rsvp" className={buttonClasses("onBlue")}>
                      RSVP now
                    </a>
                    <a href={data.calendarHref} download="ptc-100th-milestone-meeting.ics" className={buttonClasses("outlineOnBlue")}>
                      <CalendarIcon />
                      Add to calendar
                    </a>
                  </div>
                </div>
              }
              during={
                <div className="max-w-2xl">
                  <p className="inline-flex rounded-button bg-happy-yellow px-3 py-1 font-heading text-small font-semibold text-loyal-blue">
                    On now, until {data.endTimeLabel}
                  </p>
                  <h2 className="mt-4 text-h2 font-semibold md:text-h2-lg">Happening now</h2>
                  <p className="mt-3">
                    We are celebrating at {data.venue.name} right now. Come and join us.
                  </p>
                  <div className="mt-6">
                    <a href={data.directionsUrl} className={buttonClasses("onBlue")}>
                      <PinIcon />
                      Get directions
                    </a>
                  </div>
                </div>
              }
              after={
                <div className="max-w-2xl">
                  <h2 className="text-h2 font-semibold md:text-h2-lg">Thank you for celebrating our 100th Milestone Meeting with us</h2>
                  <div className="mt-6 flex flex-col gap-3 sm:flex-row">
                    <a href="#wishes" className={buttonClasses("onBlue")}>
                      Read the wishes
                    </a>
                    <ButtonLink href="/visit" variant="outlineOnBlue">
                      Visit us on a Sunday
                    </ButtonLink>
                  </div>
                </div>
              }
            />
          </div>
        </Container>
      </section>
      <div aria-hidden="true" className="flex h-2">
        <div className="flex-3 bg-true-maroon" />
        <div className="flex-1 bg-happy-yellow" />
      </div>

      <PhaseSwitch
        {...switchProps}
        before={<BeforeSections data={data} rsvp={rsvp} />}
        during={<DuringSection data={data} />}
        after={<AfterSections data={data} />}
      />

      <Section labelledBy="sunday-title" tone="fair">
        <div className="flex flex-col gap-6 md:flex-row md:items-center md:justify-between">
          <div className="max-w-2xl">
            <h2 id="sunday-title" className="text-h2 font-semibold text-loyal-blue md:text-h2-lg">
              Join us on a Sunday
            </h2>
            <p className="mt-3">
              We meet every {data.schedule.weekday}, {data.schedule.startTime} to {data.schedule.endTime}, at {data.venue.name}. Guests
              are always welcome.
            </p>
          </div>
          <div className="flex shrink-0 flex-col gap-3 sm:flex-row">
            <ButtonLink href="/visit" variant="primary">
              Visit as a guest
            </ButtonLink>
            <a href={data.whatsappUrl} className={buttonClasses("secondary")}>
              <ChatIcon />
              Chat on WhatsApp
            </a>
          </div>
        </div>
      </Section>
    </>
  );
}

function BeforeSections({ data, rsvp }: Props) {
  const { celebration: c } = data;
  const expectations = [
    `The club was chartered in ${data.charteredMonth}. This meeting celebrates how far it has come.`,
    "Members and guests are all welcome. One RSVP can save up to 10 places, including you.",
    data.venueAndTime,
    announcementLine(c),
  ];
  const rsvpFrame: FormFrame = {
    headingId: "rsvp-title",
    heading: "RSVP",
    intro: (
      <>
        Tell us you are coming, and how many people are with you, so we can plan the day. Questions first?{" "}
        <a href={data.whatsappUrl} className={linkClass}>
          Message {data.contact.name} on WhatsApp
        </a>
        .
      </>
    ),
  };
  return (
    <>
      <Section labelledBy="expect-title">
        <h2 id="expect-title" className="text-h2 font-semibold text-loyal-blue md:text-h2-lg">
          What to expect
        </h2>
        <ul className="mt-8 grid gap-4 md:grid-cols-2">
          {expectations.map((item) => (
            <li key={item} className="border-l-4 border-true-maroon pl-4">
              {item}
            </li>
          ))}
        </ul>
      </Section>

      <Section labelledBy="programme-title" tone="fair">
        <div className="grid gap-12 md:grid-cols-2">
          <div data-placeholder={c.agenda.isPlaceholder ? "agenda" : undefined}>
            <h2 id="programme-title" className="text-h2 font-semibold text-loyal-blue md:text-h2-lg">
              Agenda
            </h2>
            <p className="mt-4 flex flex-wrap items-center gap-2" data-placeholder={c.theme.isPlaceholder ? "theme" : undefined}>
              <span className="font-semibold">Theme:</span>
              {c.theme.isPlaceholder || !c.theme.value ? <TbaBadge /> : <span>{c.theme.value}</span>}
            </p>
            <ol className="mt-6 divide-y divide-cool-gray rounded-card border border-cool-gray bg-white">
              {c.agenda.items.map((item, i) => (
                <li key={i} className="flex flex-wrap items-center justify-between gap-2 px-4 py-4">
                  <span className={item.title ? "font-semibold" : "text-ink-soft"}>
                    {item.time && <span className="mr-3 font-heading text-loyal-blue tabular-nums">{item.time}</span>}
                    {item.title ?? `Agenda item ${i + 1}`}
                    {item.who && <span className="font-normal text-ink-soft">: {item.who}</span>}
                  </span>
                  {c.agenda.isPlaceholder && <TbaBadge />}
                </li>
              ))}
            </ol>
          </div>
          <div data-placeholder={c.chiefGuests.isPlaceholder ? "chief-guests" : undefined}>
            <h2 className="text-h2 font-semibold text-loyal-blue md:text-h2-lg">Chief guests</h2>
            <ul className="mt-6 grid gap-4 sm:grid-cols-2 md:grid-cols-1 lg:grid-cols-2">
              {c.chiefGuests.items.map((g, i) => (
                <li key={i} className="flex items-center gap-4 rounded-card border border-cool-gray bg-white p-4">
                  <span className="flex size-16 shrink-0 items-center justify-center rounded-full bg-fair-gray text-ink-soft">
                    <PersonIcon />
                  </span>
                  <span className="min-w-0">
                    <span className="block font-heading font-semibold text-loyal-blue">{g.name ?? g.role}</span>
                    {g.name ? <span className="block text-small text-ink-soft">{g.role}</span> : <TbaBadge />}
                    {/* Shown only when the person agreed; the read door sends null otherwise. */}
                    {g.phone && (
                      <a href={`tel:${g.phone.replace(/[^\d+]/g, "")}`} className="block text-small font-semibold text-loyal-blue underline underline-offset-4">
                        {g.phone}
                      </a>
                    )}
                    {g.email && (
                      <a href={`mailto:${g.email}`} className="block text-small font-semibold break-all text-loyal-blue underline underline-offset-4">
                        {g.email}
                      </a>
                    )}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </Section>

      <LeaderMessages messages={c.leaderMessages} />

      <Section id="rsvp" labelledBy="rsvp-title">
        <div className="mx-auto max-w-2xl">
          {rsvp.siteKey ? (
            <RsvpForm
              action={rsvp.action}
              siteKey={rsvp.siteKey}
              frame={rsvpFrame}
              meeting={{
                title: c.title,
                dateLabel: data.dateLabel,
                timeLabel: data.timeLabel,
                venue: data.venue.name,
                calendarHref: data.calendarHref,
              }}
              contact={{ name: data.contact.name, whatsappDigits: data.contact.phoneDigits }}
            />
          ) : (
            <FormPanel {...rsvpFrame}>
              <FormNotAvailable whatsappHref={data.whatsappUrl} />
            </FormPanel>
          )}
        </div>
      </Section>

      <Section labelledBy="wish-title" className="pt-0 md:pt-0">
        <div className="flex flex-col gap-6 rounded-card bg-true-maroon p-6 text-white md:flex-row md:items-center md:justify-between md:p-10">
          <div className="max-w-2xl">
            <h2 id="wish-title" className="text-h2 font-semibold md:text-h2-lg">
              Send the club a wish
            </h2>
            <p className="mt-3">Write a few words for our 100th Milestone Meeting. Wishes appear in the guestbook once a club admin approves them.</p>
          </div>
          <Link
            href="/guestbook"
            className="inline-flex min-h-12 shrink-0 items-center justify-center rounded-button bg-white px-6 py-3 text-center font-heading font-semibold text-true-maroon underline-offset-4 hover:underline active:translate-y-px"
          >
            Leave a wish
          </Link>
        </div>
      </Section>
    </>
  );
}

function DuringSection({ data }: { data: CelebrationViewData }) {
  return (
    <Section labelledBy="now-title">
      <div className="grid gap-10 md:grid-cols-2 md:gap-12">
        <div>
          <h2 id="now-title" className="text-h2 font-semibold text-loyal-blue md:text-h2-lg">
            Find us
          </h2>
          <dl className="mt-6 divide-y divide-cool-gray border-y border-cool-gray">
            <div className="grid gap-1 py-4 sm:grid-cols-[7rem_1fr] sm:gap-4">
              <dt className="font-semibold text-ink-soft">Venue</dt>
              <dd>{data.venue.name}</dd>
            </div>
            {data.venue.address && (
              <div className="grid gap-1 py-4 sm:grid-cols-[7rem_1fr] sm:gap-4">
                <dt className="font-semibold text-ink-soft">Address</dt>
                <dd>{data.venue.address}</dd>
              </div>
            )}
          </dl>
          <a href={data.directionsUrl} className={`mt-4 inline-flex min-h-11 items-center ${linkClass}`}>
            Get directions in Google Maps
          </a>
        </div>
        <div className="space-y-6">
          <p className="border-l-4 border-true-maroon pl-4 font-semibold">RSVPs for this meeting are now closed. You are still welcome to join us.</p>
          <p>
            Cannot make it? Send the club a wish for our 100th Milestone Meeting.{" "}
            <Link href="/guestbook" className={linkClass}>
              Go to the guestbook
            </Link>
            .
          </p>
        </div>
      </div>
    </Section>
  );
}

/** How many photos /100 shows; the album has them all. */
const PHOTOS_ON_PAGE = 6;

/** The day's photos: the first one large, a few more below it, each opening in the album viewer. */
function CelebrationPhotos({ photos, album }: { photos: NumberedPhoto[]; album: string }) {
  const shown = photos.slice(0, PHOTOS_ON_PAGE);
  return (
    <div className="mt-8">
      <ul className="grid grid-cols-2 gap-4 md:grid-cols-3" aria-label="Photos from the 100th Milestone Meeting">
        {shown.map((photo, i) => (
          <li key={photo.id} className={i === 0 ? "col-span-2 md:col-span-3" : undefined}>
            <figure>
              <a
                href={`${album}#photo-${photo.viewerIndex}`}
                className={`relative block overflow-hidden rounded-card bg-fair-gray ${i === 0 ? "aspect-[16/9] md:aspect-[21/9]" : "aspect-[4/3]"}`}
              >
                <Image
                  src={photo.src}
                  alt={photo.alt}
                  fill
                  sizes={i === 0 ? "(min-width: 1280px) 1216px, 100vw" : "(min-width: 768px) 33vw, 50vw"}
                  loading={i === 0 ? "eager" : "lazy"}
                  className={photo.kind === "poster" ? "object-contain" : "object-cover"}
                />
                <span className="sr-only">, open larger</span>
              </a>
              {photo.caption && <figcaption className="mt-2 text-small font-semibold text-ink">{photo.caption}</figcaption>}
            </figure>
          </li>
        ))}
      </ul>
      <Link href={album} className={`mt-6 inline-flex min-h-11 items-center ${linkClass}`}>
        {photos.length > shown.length ? `See all ${photos.length} photos` : "Open the photo album"}
      </Link>
    </div>
  );
}

function AfterSections({ data }: { data: CelebrationViewData }) {
  return (
    <>
      <Section labelledBy="photos-title">
        <h2 id="photos-title" className="text-h2 font-semibold text-loyal-blue md:text-h2-lg">
          Photos from the day
        </h2>
        {data.photos.length > 0 ? (
          <CelebrationPhotos photos={data.photos} album={`/gallery/${data.celebration.meeting.number}`} />
        ) : (
          <figure
            data-placeholder="photos"
            className="mt-8 flex aspect-[16/9] items-end overflow-hidden rounded-card bg-loyal-blue md:aspect-[21/9]"
          >
            <figcaption className="m-4 flex flex-wrap items-center gap-2 rounded-button bg-white px-3 py-2 text-small font-semibold text-ink">
              Photos from the celebration will be shared here.
              <TbaBadge>Coming soon</TbaBadge>
            </figcaption>
          </figure>
        )}
      </Section>

      <LeaderMessages messages={data.celebration.leaderMessages} tone="fair" />

      <Section id="wishes" labelledBy="latest-wishes-title" tone="fair">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
          <h2 id="latest-wishes-title" className="text-h2 font-semibold text-loyal-blue md:text-h2-lg">
            Wishes from the guestbook
          </h2>
          <Link href="/guestbook" className={`inline-flex min-h-11 items-center ${linkClass}`}>
            Read all wishes or leave one
          </Link>
        </div>
        <div className="mt-8">
          {data.wishes && data.wishes.length > 0 ? (
            <WishList wishes={data.wishes} label="Latest wishes" />
          ) : (
            <p>
              Wishes appear here once a club admin approves them.{" "}
              <Link href="/guestbook" className={linkClass}>
                Leave a wish
              </Link>
              .
            </p>
          )}
        </div>
      </Section>
    </>
  );
}
