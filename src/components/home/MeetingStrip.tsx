import { Container } from "@/components/ui/Section";
import type { HomeData } from "./load";

/** Hero B's meeting details: When / Where / Arrive by, in one strip. */
export function MeetingStrip({ data }: { data: HomeData }) {
  const { nextMeeting, settings } = data;
  const items = [
    {
      term: "When",
      main: nextMeeting ? nextMeeting.date : `Every ${settings.schedule.weekday}`,
      sub: nextMeeting ? `${nextMeeting.time} · ${nextMeeting.label} · ${nextMeeting.theme}` : data.scheduleTime,
    },
    { term: "Where", main: settings.venue.name, sub: data.address },
    {
      term: "Arrive by",
      main: `Please arrive by ${settings.schedule.arriveBy}`,
      sub: `The meeting starts at ${settings.schedule.startTime}.`,
    },
  ];
  return (
    <section aria-labelledby="next-meeting-title" className="border-y border-cool-gray bg-fair-gray">
      <Container className="py-8 md:py-12">
        <h2 id="next-meeting-title" className="font-heading text-small font-semibold tracking-wide text-true-maroon uppercase">
          Next meeting
        </h2>
        <dl className="mt-6 grid gap-6 md:grid-cols-3 md:gap-0 md:divide-x md:divide-cool-gray">
          {items.map((item) => (
            <div key={item.term} className="md:px-8 md:first:pl-0 md:last:pr-0">
              <dt className="font-heading text-small font-semibold text-ink-soft">{item.term}</dt>
              <dd className="mt-1 font-heading text-h3 font-semibold text-loyal-blue">{item.main}</dd>
              <dd className="mt-1 text-ink-soft">{item.sub}</dd>
            </div>
          ))}
        </dl>
      </Container>
    </section>
  );
}
