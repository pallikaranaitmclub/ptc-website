import type { Metadata } from "next";
import { cacheLife, cacheTag } from "next/cache";
import Link from "next/link";
import { PageHero } from "@/components/club/PageHero";
import { VisitInvite } from "@/components/club/VisitInvite";
import { cardClass, emptyClass, h2Class, linkClass } from "@/components/club/styles";
import { Section } from "@/components/ui/Section";
import { getSiteSettings } from "@/lib/content";
import { CONTENT_TAGS, PUBLIC_CACHE_LIFE } from "@/lib/content/cache";
import { AWARD_GROUPS, getAwards, parseAwardType } from "@/lib/content/club";
import type { Award } from "@/lib/content/types";
import { formatCalendarDate } from "@/lib/datetime";
import { pageMetadata } from "@/lib/page-metadata";

// The filter is a plain link (?type=), so it works without JavaScript; the page
// renders per request and the awards are cached for a minute.
export const instant = false;

const title = "Wall of Fame";
const description =
  "Meeting awards, contest results and Pathways achievements of members of Pallikaranai Toastmasters Club in Chennai.";

export const metadata: Metadata = pageMetadata({ title, description, path: "/wall-of-fame" });

async function loadAwards(): Promise<Award[]> {
  "use cache";
  cacheLife(PUBLIC_CACHE_LIFE);
  cacheTag(CONTENT_TAGS.awards, CONTENT_TAGS.people, CONTENT_TAGS.meetings);
  return getAwards();
}

const chipClass = (active: boolean) =>
  `inline-flex min-h-11 items-center rounded-button border-2 px-4 font-heading text-small font-semibold underline-offset-4 hover:underline ${
    active ? "border-loyal-blue bg-loyal-blue text-white" : "border-loyal-blue bg-white text-loyal-blue"
  }`;

export default async function WallOfFamePage({ searchParams }: PageProps<"/wall-of-fame">) {
  const type = parseAwardType((await searchParams).type);
  const [awards, settings] = await Promise.all([loadAwards(), getSiteSettings()]);
  const groups = AWARD_GROUPS.filter((g) => type === null || g.category === type);

  return (
    <>
      <PageHero id="fame-title" eyebrow="Celebrating our members" title="Wall of Fame">
        <p>Every speech, evaluation and role is a step forward. Here we cheer the awards our members have won.</p>
      </PageHero>

      <Section labelledBy="awards-title">
        <h2 id="awards-title" className="sr-only">
          Awards
        </h2>
        <nav aria-label="Show awards">
          <ul className="flex flex-wrap gap-2">
            <li>
              <Link href="/wall-of-fame" aria-current={type === null ? "page" : undefined} className={chipClass(type === null)}>
                All
              </Link>
            </li>
            {AWARD_GROUPS.map((g) => (
              <li key={g.type}>
                <Link href={`/wall-of-fame?type=${g.type}`} aria-current={type === g.category ? "page" : undefined} className={chipClass(type === g.category)}>
                  {g.label}
                </Link>
              </li>
            ))}
          </ul>
        </nav>

        <div className="mt-10 space-y-12">
          {groups.map((g) => {
            const list = awards.filter((a) => a.category === g.category);
            const headingId = `group-${g.type}`;
            return (
              <section key={g.type} aria-labelledby={headingId}>
                <h3 id={headingId} className={h2Class}>
                  {g.label}
                </h3>
                {list.length === 0 ? (
                  <div className={`mt-6 ${emptyClass}`}>
                    <p>{g.empty}</p>
                    <p className="mt-2">
                      <Link href="/visit" className={linkClass}>
                        Come to a meeting and cheer the next winners
                      </Link>
                    </p>
                  </div>
                ) : (
                  <ul className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                    {list.map((a) => (
                      <li key={a.id} className={cardClass}>
                        <p className="font-heading text-small font-semibold tracking-wide text-true-maroon uppercase">{a.title}</p>
                        <p className="mt-2 font-heading text-h3 font-semibold text-loyal-blue">{a.personName}</p>
                        <p className="mt-2 text-small text-ink-soft">
                          <time dateTime={a.awardedOn}>{formatCalendarDate(a.awardedOn, "dayMonthYear")}</time>
                          {a.meetingNumber !== null && (
                            <>
                              {" · "}
                              <Link href={`/meetings/${a.meetingNumber}`} className={linkClass}>
                                Meeting #{a.meetingNumber}
                              </Link>
                            </>
                          )}
                        </p>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            );
          })}
        </div>
      </Section>

      <VisitInvite settings={settings} />
    </>
  );
}
