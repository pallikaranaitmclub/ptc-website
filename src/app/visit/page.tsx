import type { Metadata } from "next";
import Link from "next/link";
import { pageMetadata } from "@/lib/page-metadata";
import { cacheLife, cacheTag } from "next/cache";
import { CONTENT_TAGS } from "@/lib/content/cache";
import { FormNotAvailable } from "@/components/forms/FormNotAvailable";
import { FormPanel, type FormFrame } from "@/components/forms/FormPanel";
import { VisitForm } from "@/components/forms/VisitForm";
import { OrganizationLd } from "@/components/club/OrganizationLd";
import { Container, Section } from "@/components/ui/Section";
import { getMeetings, getSiteSettings } from "@/lib/content";
import { upcomingSundays } from "@/lib/forms/visit-dates";
import { directionsUrl, fullAddress, whatsappUrl } from "@/lib/links";
import { serverNow } from "@/lib/test-clock";
import { registerGuest } from "./actions";

// The page is prerendered; only the form submission runs per request.
export const ensureStatic = "navigation";

const title = "Visit a Toastmasters club in Chennai as a guest | Pallikaranai Toastmasters";
const description =
  "Come to Toastmasters Pallikaranai, a friendly public speaking club in Chennai, as a guest any Sunday, 4:00 PM to 6:00 PM. Tell us which Sunday you would like to come.";

export const metadata: Metadata = pageMetadata({ title, description, path: "/visit", absolute: true });

/** The next six Sundays, refreshed hourly; the form refreshes them again in the browser. */
async function visitDates(startTime: string): Promise<string[]> {
  "use cache";
  cacheLife("hours");
  return upcomingSundays(serverNow(), startTime);
}

/** Published meetings for an invite link's m (the browser keeps only upcoming ones on the offered Sundays). */
async function inviteMeetings(): Promise<{ number: number; startsAt: string }[]> {
  "use cache";
  cacheLife("hours");
  cacheTag(CONTENT_TAGS.meetings);
  const now = serverNow().getTime();
  return (await getMeetings())
    .filter((m) => Date.parse(m.startsAt) > now - 7 * 24 * 60 * 60 * 1000)
    .map((m) => ({ number: m.number, startsAt: m.startsAt }));
}

export default async function VisitPage() {
  const settings = await getSiteSettings();
  const { club, schedule, venue, contact } = settings;
  const [dates, meetings] = await Promise.all([visitDates(schedule.startTime), inviteMeetings()]);
  const address = fullAddress(venue);
  const siteKey = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY ?? "";
  const expectations = [
    `Please arrive by ${schedule.arriveBy}. The meeting runs ${schedule.startTime} to ${schedule.endTime} every ${schedule.weekday} (${schedule.timeZoneLabel}).`,
    "Your first two visits are free.",
    "You can just watch and see how a meeting works.",
  ];
  const frame: FormFrame = {
    headingId: "register-title",
    heading: "Tell us you are coming",
    intro: (
      <>
        Questions first?{" "}
        <a
          href={whatsappUrl(contact.whatsappDigits, contact.whatsappMessage)}
          className="font-semibold text-loyal-blue underline underline-offset-4 hover:no-underline"
        >
          Message {contact.name} on WhatsApp
        </a>
        .
      </>
    ),
  };

  return (
    <>
      <OrganizationLd settings={settings} />
      <section aria-labelledby="visit-title" className="bg-loyal-blue py-14 text-white md:py-24">
        <Container>
          <p className="font-heading text-small font-semibold tracking-wide text-happy-yellow uppercase">
            Every {schedule.weekday} · {schedule.startTime} to {schedule.endTime}
          </p>
          <h1 id="visit-title" className="mt-4 text-h1 font-bold md:text-h1-lg">
            Visit as a guest
          </h1>
          <p className="mt-6 max-w-2xl text-body md:text-h3-lg md:leading-normal">
            {club.name} is a public speaking club in Chennai. Guests are welcome every {schedule.weekday}.
          </p>
        </Container>
      </section>

      <Section labelledBy="expect-title">
        <div className="grid gap-10 md:grid-cols-2 md:gap-12">
          <div>
            <h2 id="expect-title" className="text-h2 font-semibold text-loyal-blue md:text-h2-lg">
              Your first visit
            </h2>
            <ul className="mt-8 space-y-4">
              {expectations.map((item) => (
                <li key={item} className="border-l-4 border-loyal-blue pl-4">
                  {item}
                </li>
              ))}
            </ul>
            <p className="mt-6">
              Curious what speaking on the spot feels like?{" "}
              <Link href="/table-topics" className="font-semibold text-loyal-blue underline underline-offset-4 hover:no-underline">
                Try a practice Table Topic
              </Link>
              .
            </p>
          </div>
          <div>
            <h2 className="text-h2 font-semibold text-loyal-blue md:text-h2-lg">Where we meet</h2>
            <dl className="mt-8 divide-y divide-cool-gray border-y border-cool-gray">
              <div className="grid gap-1 py-4 sm:grid-cols-[7rem_1fr] sm:gap-4">
                <dt className="font-semibold text-ink-soft">Venue</dt>
                <dd>{venue.name}</dd>
              </div>
              <div className="grid gap-1 py-4 sm:grid-cols-[7rem_1fr] sm:gap-4">
                <dt className="font-semibold text-ink-soft">Address</dt>
                <dd>{address}</dd>
              </div>
            </dl>
            <a
              href={directionsUrl(venue)}
              className="mt-4 inline-flex min-h-11 items-center font-semibold text-loyal-blue underline underline-offset-4 hover:no-underline"
            >
              Get directions in Google Maps
            </a>
          </div>
        </div>
      </Section>

      <Section labelledBy="register-title" tone="fair">
        <div className="mx-auto max-w-2xl">
          {siteKey ? (
            <VisitForm
              action={registerGuest}
              siteKey={siteKey}
              frame={frame}
              initialDates={dates}
              meetings={meetings}
              club={{
                name: club.name,
                startTime: schedule.startTime,
                endTime: schedule.endTime,
                arriveBy: schedule.arriveBy,
                timeZoneLabel: schedule.timeZoneLabel,
                venueName: venue.name,
                address,
                whatsappDigits: contact.whatsappDigits,
              }}
            />
          ) : (
            <FormPanel {...frame}>
              <FormNotAvailable whatsappHref={whatsappUrl(contact.whatsappDigits, contact.whatsappMessage)} />
            </FormPanel>
          )}
        </div>
      </Section>
    </>
  );
}
