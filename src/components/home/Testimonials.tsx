import Link from "next/link";
import { TestimonialCaption } from "@/components/club/TestimonialCaption";
import { Section } from "@/components/ui/Section";
import type { HomeData } from "./load";

/** The home page shows the first few quotes; /testimonials has them all. */
const HOME_QUOTES = 3;

export function Testimonials({ data }: { data: HomeData }) {
  const { testimonials } = data;
  return (
    <Section labelledBy="testimonials-title">
      <h2 id="testimonials-title" className="text-h2 font-semibold text-loyal-blue md:text-h2-lg">
        What members say
      </h2>
      {testimonials.isPlaceholder && (
        <p className="mt-4 inline-block rounded-button bg-happy-yellow px-3 py-1 text-small font-semibold text-loyal-blue">
          Placeholder: real member quotes and photos will replace these before launch.
        </p>
      )}
      <ul className="mt-10 grid gap-6 md:grid-cols-3">
        {testimonials.items.slice(0, HOME_QUOTES).map((item) => (
          <li key={item.name} className="flex flex-col rounded-card border border-cool-gray bg-white p-6">
            <figure className="flex flex-1 flex-col">
              <blockquote className="flex-1">
                <p>&ldquo;{item.quote}&rdquo;</p>
              </blockquote>
              <TestimonialCaption item={item} />
            </figure>
          </li>
        ))}
      </ul>
      {!testimonials.isPlaceholder && (
        <p className="mt-8">
          <Link href="/testimonials" className="inline-flex min-h-11 items-center font-semibold text-loyal-blue underline underline-offset-4 hover:no-underline">
            Read more from our members
          </Link>
        </p>
      )}
    </Section>
  );
}
