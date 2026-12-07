import type { Metadata } from "next";
import { cacheLife, cacheTag } from "next/cache";
import Link from "next/link";
import { PageHero } from "@/components/club/PageHero";
import { VisitInvite } from "@/components/club/VisitInvite";
import { h2Class, linkClass } from "@/components/club/styles";
import { Section } from "@/components/ui/Section";
import { getCelebration, getMeetings, getSiteSettings } from "@/lib/content";
import { CONTENT_TAGS, PUBLIC_CACHE_LIFE } from "@/lib/content/cache";
import { getMilestones, journeyEntries, type JourneyEntry } from "@/lib/content/club";
import type { SiteSettings } from "@/lib/content/types";
import { formatCalendarDate } from "@/lib/datetime";
import { indiaDate } from "@/lib/forms/visit-dates";
import { pageMetadata } from "@/lib/page-metadata";
import { serverNow } from "@/lib/test-clock";

const title = "Our journey";
const description =
  "The story of Pallikaranai Toastmasters Club in Chennai, from its charter on 1 October 2024 to the 100th Milestone Meeting, one milestone at a time.";

export const metadata: Metadata = pageMetadata({ title, description, path: "/journey" });

const KIND_LABEL: Record<string, string> = { charter: "Charter", contest: "Contest", milestone: "Milestone meeting" };

/** The timeline, oldest first, worked out at most once a minute. */
async function loadJourney(): Promise<{ entries: JourneyEntry[]; today: string; settings: SiteSettings }> {
  "use cache";
  cacheLife(PUBLIC_CACHE_LIFE);
  cacheTag(CONTENT_TAGS.milestones, CONTENT_TAGS.meetings, CONTENT_TAGS.settings);
  const [milestones, meetings, celebration, settings] = await Promise.all([getMilestones(), getMeetings(), getCelebration(), getSiteSettings()]);
  return {
    entries: journeyEntries(
      milestones,
      meetings.map((m) => m.number),
      celebration.meeting.number,
    ),
    today: indiaDate(serverNow()),
    settings,
  };
}

export default async function JourneyPage() {
  const { entries, today, settings } = await loadJourney();
  return (
    <>
      <PageHero id="journey-title" eyebrow={`Chartered ${formatCalendarDate(settings.club.charteredOn, "dayMonthYear")}`} title="Our journey">
        <p>How {settings.club.name} has grown, from the day it was chartered to the meetings ahead.</p>
      </PageHero>

      <Section labelledBy="timeline-title">
        <h2 id="timeline-title" className={h2Class}>
          Milestones
        </h2>
        {entries.length === 0 ? (
          <p className="mt-8">Our milestones will be listed here soon.</p>
        ) : (
          <ol className="mt-10 max-w-3xl border-l-2 border-loyal-blue" aria-label="Club milestones, oldest first">
            {entries.map((e) => {
              const ahead = e.date !== null && e.date > today;
              return (
                <li key={e.id} className="relative pb-10 pl-8 last:pb-0">
                  <span
                    aria-hidden="true"
                    className={`absolute top-1.5 -left-[9px] size-4 rounded-full border-2 border-white ${e.kind === "milestone" ? "bg-true-maroon" : "bg-loyal-blue"}`}
                  />
                  <p className="font-heading text-small font-semibold text-true-maroon">
                    {e.date === null || e.isPlaceholder ? (
                      <span data-placeholder="date">Date to be confirmed</span>
                    ) : (
                      <time dateTime={e.date}>{formatCalendarDate(e.date, "dayMonthYear")}</time>
                    )}
                    {KIND_LABEL[e.kind] && <span className="text-ink-soft"> · {KIND_LABEL[e.kind]}</span>}
                    {ahead && (
                      <span className="ml-2 inline-block rounded-button bg-happy-yellow px-2 text-loyal-blue">Coming up</span>
                    )}
                  </p>
                  <h3 className="mt-1 text-h3 font-semibold text-loyal-blue md:text-h3-lg">{e.title}</h3>
                  {e.body && <p className="mt-2 whitespace-pre-line">{e.body}</p>}
                  {e.href && (
                    <p className="mt-2">
                      <Link href={e.href} className={`${linkClass} inline-flex min-h-11 items-center`}>
                        {e.linkLabel}
                      </Link>
                    </p>
                  )}
                </li>
              );
            })}
          </ol>
        )}
      </Section>

      <VisitInvite settings={settings} />
    </>
  );
}
