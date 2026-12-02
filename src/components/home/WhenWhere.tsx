import { Section } from "@/components/ui/Section";
import type { HomeData } from "./load";
import { MapCard } from "./MapCard";

export function WhenWhere({ data }: { data: HomeData }) {
  const { schedule, venue } = data.settings;
  const rows = [
    { term: "Day", value: `Every ${schedule.weekday}` },
    { term: "Time", value: `${data.scheduleTime} (${schedule.timeZoneLabel})` },
    { term: "Venue", value: venue.name },
    { term: "Address", value: data.address },
  ];
  return (
    <Section id="when-where" labelledBy="when-where-title">
      <div className="grid gap-10 md:grid-cols-2 md:gap-12">
        <div>
          <h2 id="when-where-title" className="text-h2 font-semibold text-loyal-blue md:text-h2-lg">
            When and where
          </h2>
          <dl className="mt-8 divide-y divide-cool-gray border-y border-cool-gray">
            {rows.map((row) => (
              <div key={row.term} className="grid gap-1 py-4 sm:grid-cols-[7rem_1fr] sm:gap-4">
                <dt className="font-semibold text-ink-soft">{row.term}</dt>
                <dd className="text-ink">{row.value}</dd>
              </div>
            ))}
          </dl>
          <p className="mt-6 border-l-4 border-happy-yellow pl-4 font-heading font-semibold text-loyal-blue">
            Please arrive by {schedule.arriveBy}.
          </p>
        </div>
        <MapCard embedUrl={data.mapEmbedUrl} directionsUrl={data.directionsUrl} venueName={venue.name} />
      </div>
    </Section>
  );
}
