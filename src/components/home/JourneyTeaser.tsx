import Link from "next/link";
import { Section } from "@/components/ui/Section";
import type { HomeData } from "./load";

export function JourneyTeaser({ data }: { data: HomeData }) {
  const { celebration } = data;
  return (
    <Section labelledBy="journey-title">
      <h2 id="journey-title" className="text-h2 font-semibold text-loyal-blue md:text-h2-lg">
        Our journey so far
      </h2>
      <div className="mt-8 grid gap-8 md:grid-cols-[1fr_2fr] md:items-end md:gap-12">
        <div>
          {/* The meeting count is not confirmed, so the teaser shows the charter date, not a number of meetings. */}
          <p className="font-heading leading-tight font-bold text-loyal-blue">
            <span className="block text-h3 font-semibold md:text-h3-lg">Chartered</span>
            <span className="mt-2 block text-h1 md:text-h1-lg">{data.charteredLabel}</span>
          </p>
        </div>
        <div>
          <p>
            The club was chartered on {data.charteredLabel}. Read how it started, and see the milestones along the way.
          </p>
          <Link
            href="/journey"
            className="mt-4 inline-flex min-h-11 items-center font-semibold text-loyal-blue underline underline-offset-4 hover:no-underline"
          >
            Read our journey
          </Link>
        </div>
      </div>

      <div className="mt-12 flex flex-col gap-6 rounded-card bg-true-maroon p-6 text-white md:mt-16 md:flex-row md:items-center md:justify-between md:p-10">
        <div>
          <p className="font-heading text-small font-semibold tracking-wide text-happy-yellow uppercase">{celebration.dateLabel}</p>
          <p className="mt-2 font-heading text-h2 font-bold md:text-h2-lg">{celebration.title}</p>
          <p className="mt-2 text-white">
            {celebration.details.agenda}. {celebration.details.chiefGuests}.
          </p>
        </div>
        <Link
          href={celebration.path}
          className="inline-flex min-h-12 shrink-0 items-center justify-center rounded-button bg-white px-6 py-3 text-center font-heading font-semibold text-true-maroon underline-offset-4 hover:underline active:translate-y-px"
        >
          Milestone meeting details
        </Link>
      </div>
    </Section>
  );
}
