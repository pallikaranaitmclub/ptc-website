import type { Metadata } from "next";
import { cacheLife, cacheTag } from "next/cache";
import Image from "next/image";
import { PageHero } from "@/components/club/PageHero";
import { VisitInvite } from "@/components/club/VisitInvite";
import { cardClass, emptyClass, h2Class } from "@/components/club/styles";
import { ButtonLink, buttonClasses } from "@/components/ui/Button";
import { Section } from "@/components/ui/Section";
import { getSiteSettings } from "@/lib/content";
import { CONTENT_TAGS, PUBLIC_CACHE_LIFE } from "@/lib/content/cache";
import { getNewsletters, monthYear, type NewsletterIssue } from "@/lib/content/gallery";
import { formatBytes } from "@/lib/media/files";
import { pageMetadata } from "@/lib/page-metadata";

const NAME = "The Pallikaranai Pulse";
const title = "Newsletter";
const description = `${NAME}, the newsletter of Pallikaranai Toastmasters Club in Chennai. Read every issue as a PDF.`;

export const metadata: Metadata = pageMetadata({ title: `${NAME} newsletter`, description, path: "/newsletter" });

async function loadIssues(): Promise<NewsletterIssue[]> {
  "use cache";
  cacheLife(PUBLIC_CACHE_LIFE);
  cacheTag(CONTENT_TAGS.newsletters);
  return getNewsletters();
}

export default async function NewsletterPage() {
  const [issues, settings] = await Promise.all([loadIssues(), getSiteSettings()]);
  return (
    <>
      <PageHero id="newsletter-title" eyebrow={title} title={NAME}>
        <p>News, speeches and stories from our club, written by our members.</p>
      </PageHero>

      <Section labelledBy="issues-title">
        <h2 id="issues-title" className={h2Class}>
          All issues
        </h2>
        {issues.length === 0 ? (
          <div className={`mt-8 ${emptyClass}`}>
            <p>The first issue is on its way. Until then, come and meet us at a meeting.</p>
            <div className="mt-6">
              <ButtonLink href="/visit" variant="primary">
                Visit as a guest
              </ButtonLink>
            </div>
          </div>
        ) : (
          <ul className="mt-8 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {issues.map((issue, i) => {
              const when = monthYear(issue.publishedOn);
              return (
                <li key={issue.id} className={`${cardClass} flex flex-col`} data-testid="newsletter-issue">
                  {issue.coverUrl && (
                    <div className="relative mb-4 aspect-[3/4] overflow-hidden rounded-button bg-fair-gray">
                      <Image
                        src={issue.coverUrl}
                        alt={`Cover of ${NAME} issue ${issue.issueNumber}`}
                        fill
                        sizes="(min-width: 1024px) 300px, (min-width: 640px) 45vw, calc(100vw - 72px)"
                        loading={i === 0 ? "eager" : "lazy"}
                        className="object-cover"
                      />
                    </div>
                  )}
                  <p className="font-heading text-small font-semibold tracking-wide text-true-maroon uppercase">Issue {issue.issueNumber}</p>
                  <h3 className="mt-2 font-heading text-h3 font-semibold text-loyal-blue">{issue.title}</h3>
                  {when && <p className="mt-1 text-ink-soft">{when}</p>}
                  <div className="mt-auto pt-5">
                    <a href={issue.pdfUrl} type="application/pdf" className={buttonClasses("secondary", "w-full")}>
                      <span>
                        Read the PDF<span className="sr-only">: issue {issue.issueNumber}</span>
                        {issue.pdfSize ? ` (${formatBytes(issue.pdfSize)})` : ""}
                      </span>
                    </a>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </Section>

      <VisitInvite settings={settings} />
    </>
  );
}
