import type { Metadata } from "next";
import { cacheLife, cacheTag } from "next/cache";
import Link from "next/link";
import { PageHero } from "@/components/club/PageHero";
import { VisitInvite } from "@/components/club/VisitInvite";
import { emptyClass, h2Class, linkClass } from "@/components/club/styles";
import { TestimonialCaption } from "@/components/club/TestimonialCaption";
import { Section } from "@/components/ui/Section";
import { getHomeTestimonials, getSiteSettings } from "@/lib/content";
import { CONTENT_TAGS, PUBLIC_CACHE_LIFE } from "@/lib/content/cache";
import { getExcom, testimonialRoles } from "@/lib/content/club";
import type { Testimonials } from "@/lib/content/types";
import { pageMetadata } from "@/lib/page-metadata";

const title = "What members say";
const description = "Members of Pallikaranai Toastmasters Club in Chennai, in their own words, on what the club has meant to them.";

export const metadata: Metadata = pageMetadata({ title, description, path: "/testimonials" });

/** The same source as the home page teaser (public_testimonials through getHomeTestimonials). */
async function loadTestimonials(): Promise<Testimonials> {
  "use cache";
  cacheLife(PUBLIC_CACHE_LIFE);
  cacheTag(CONTENT_TAGS.testimonials, CONTENT_TAGS.people, CONTENT_TAGS.excom);
  const [testimonials, excom] = await Promise.all([getHomeTestimonials(), getExcom()]);
  return testimonialRoles(testimonials, excom);
}

export default async function TestimonialsPage() {
  const [testimonials, settings] = await Promise.all([loadTestimonials(), getSiteSettings()]);
  // Placeholder quotes stay on the home page teaser only; this page shows real, consented quotes.
  const items = testimonials.isPlaceholder ? [] : testimonials.items;
  return (
    <>
      <PageHero id="testimonials-title" eyebrow="In their own words" title="What members say">
        <p>Each quote is shared with the member&rsquo;s permission.</p>
      </PageHero>

      <Section labelledBy="quotes-title">
        <h2 id="quotes-title" className={h2Class}>
          Member stories
        </h2>
        {items.length === 0 ? (
          <div className={`mt-8 ${emptyClass}`}>
            <p>Member stories are coming soon. The best way to hear them is to meet our members on a Sunday.</p>
            <p className="mt-2">
              <Link href="/visit" className={linkClass}>
                Visit as a guest
              </Link>
            </p>
          </div>
        ) : (
          <ul className="mt-8 grid gap-6 md:grid-cols-2 lg:grid-cols-3">
            {items.map((item, i) => (
              <li key={`${item.name}-${i}`} className="flex flex-col rounded-card border border-cool-gray bg-white p-6">
                <figure className="flex flex-1 flex-col">
                  <blockquote className="flex-1">
                    <p className="whitespace-pre-line">&ldquo;{item.quote}&rdquo;</p>
                  </blockquote>
                  <TestimonialCaption item={item} />
                </figure>
              </li>
            ))}
          </ul>
        )}
      </Section>

      <VisitInvite settings={settings} />
    </>
  );
}
