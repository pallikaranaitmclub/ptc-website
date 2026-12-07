import type { Metadata } from "next";
import { cacheLife, cacheTag } from "next/cache";
import { PageHero } from "@/components/club/PageHero";
import { VisitInvite } from "@/components/club/VisitInvite";
import { h2Class, linkClass } from "@/components/club/styles";
import { Section } from "@/components/ui/Section";
import { getSiteSettings } from "@/lib/content";
import { CONTENT_TAGS, PUBLIC_CACHE_LIFE } from "@/lib/content/cache";
import { getFaqs } from "@/lib/content/club";
import type { Faq } from "@/lib/content/types";
import { faqPageJsonLd, jsonLdScript } from "@/lib/jsonld";
import { pageMetadata } from "@/lib/page-metadata";

const title = "New to Toastmasters?";
const description =
  "Questions people ask before their first visit to Pallikaranai Toastmasters Club in Chennai: what happens at a meeting, and when and where we meet.";

export const metadata: Metadata = pageMetadata({ title, description, path: "/new-to-toastmasters" });

async function loadFaqs(): Promise<{ faqs: Faq[]; ld: string | null }> {
  "use cache";
  cacheLife(PUBLIC_CACHE_LIFE);
  cacheTag(CONTENT_TAGS.faqs);
  const faqs = await getFaqs();
  const ld = faqPageJsonLd(faqs);
  return { faqs, ld: ld ? jsonLdScript(ld) : null };
}

export default async function NewToToastmastersPage() {
  const [{ faqs, ld }, settings] = await Promise.all([loadFaqs(), getSiteSettings()]);
  return (
    <>
      {/* FAQPage structured data lists only the questions that have an answer. */}
      {ld && <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: ld }} />}
      <PageHero id="new-title" eyebrow="Your first visit" title="New to Toastmasters?">
        <p>Short answers to the questions guests often ask. Tap a question to see its answer.</p>
      </PageHero>

      <Section labelledBy="faq-title">
        <h2 id="faq-title" className={h2Class}>
          Questions and answers
        </h2>
        {faqs.length === 0 ? (
          <p className="mt-8">Questions and answers will be listed here soon.</p>
        ) : (
          <div className="mt-8 max-w-3xl divide-y divide-cool-gray rounded-card border border-cool-gray bg-white">
            {faqs.map((f) => (
              <details key={f.id} className="group">
                <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between gap-4 px-4 py-3 font-heading font-semibold text-loyal-blue md:px-6 [&::-webkit-details-marker]:hidden">
                  <span>{f.question}</span>
                  <svg aria-hidden="true" viewBox="0 0 20 20" width="20" height="20" className="shrink-0 transition-transform duration-200 ease-out group-open:rotate-180" fill="none" stroke="currentColor" strokeWidth="2.5">
                    <path d="M5 7.5l5 5 5-5" />
                  </svg>
                </summary>
                <div className="px-4 pb-5 md:px-6">
                  {f.isPlaceholder || !f.answer ? (
                    <p className="inline-block rounded-button bg-happy-yellow px-3 py-1 text-small font-semibold text-loyal-blue">Answer coming soon</p>
                  ) : (
                    <p className="whitespace-pre-line">{f.answer}</p>
                  )}
                </div>
              </details>
            ))}
          </div>
        )}
        <p className="mt-8 max-w-3xl">
          Want to know more about the organisation behind the club?{" "}
          <a href={settings.links.toastmasters} className={linkClass}>
            About Toastmasters International
          </a>
          .
        </p>
      </Section>

      <VisitInvite settings={settings} />
    </>
  );
}
