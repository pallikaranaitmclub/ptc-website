import Link from "next/link";
import type { HomeData } from "./load";

/** The next meeting at a glance. One card, no nested cards. */
export function NextMeetingCard({ data }: { data: HomeData }) {
  const { nextMeeting, settings } = data;
  return (
    <section
      aria-labelledby="next-meeting-title"
      className="rounded-card border border-cool-gray bg-white p-6 shadow-[0_8px_24px_rgba(0,65,101,0.10)] md:p-8"
    >
      <div className="flex flex-col gap-6 md:flex-row md:items-center md:justify-between md:gap-12">
        <div>
          <h2 id="next-meeting-title" className="font-heading text-small font-semibold tracking-wide text-true-maroon uppercase">
            Next meeting
          </h2>
          {nextMeeting ? (
            <>
              <p className="mt-2 font-heading text-h2 font-bold text-loyal-blue md:text-h2-lg">{nextMeeting.label}</p>
              <p className="mt-2 font-semibold text-ink">{nextMeeting.date}</p>
              <p className="text-ink">{nextMeeting.time}</p>
              <p className="mt-1 text-ink-soft">{nextMeeting.theme}</p>
            </>
          ) : (
            <p className="mt-2 text-ink">
              We meet every {settings.schedule.weekday}, {data.scheduleTime}. Details of the next meeting will be posted here soon.
            </p>
          )}
        </div>
        <dl className="grid gap-x-8 gap-y-4 border-t border-cool-gray pt-6 sm:grid-cols-2 md:min-w-[22rem] md:border-t-0 md:border-l md:pt-0 md:pl-12">
          <div>
            <dt className="text-small font-semibold text-ink-soft">Where</dt>
            <dd className="font-semibold text-ink">{settings.venue.name}</dd>
          </div>
          <div>
            <dt className="text-small font-semibold text-ink-soft">Arrive by</dt>
            <dd className="font-semibold text-ink">{settings.schedule.arriveBy}</dd>
            <dd>
              <Link href="#when-where" className="inline-flex min-h-11 items-center text-small font-semibold text-loyal-blue underline underline-offset-4 hover:no-underline">
                Directions and map
              </Link>
            </dd>
          </div>
        </dl>
      </div>
    </section>
  );
}
