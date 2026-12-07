import { TAGLINE } from "@/content/brand";
import { Section } from "@/components/ui/Section";
import type { HomeData } from "./load";

export function WhoWeAre({ data }: { data: HomeData }) {
  const { club, links } = data.settings;
  const linkClass = "font-semibold text-loyal-blue underline underline-offset-4 hover:no-underline";
  return (
    <Section labelledBy="who-title" tone="fair">
      <div className="grid gap-10 md:grid-cols-[2fr_3fr] md:gap-16">
        <div>
          <h2 id="who-title" className="text-h2 font-semibold text-loyal-blue md:text-h2-lg">
            Who we are
          </h2>
          <p className="mt-6">
            {club.name} is a community club in {club.city}, part of{" "}
            <a className={linkClass} href={links.toastmasters}>
              Toastmasters International
            </a>{" "}
            in{" "}
            <a className={linkClass} href={links.district}>
              District {club.district}
            </a>
            , Division {club.division}, Area {club.area}.
          </p>
          <p className="mt-6 font-heading text-h3 font-semibold text-true-maroon md:text-h3-lg">{TAGLINE}</p>
        </div>
        <figure className="border-l-4 border-true-maroon pl-6 md:pl-8">
          <figcaption className="font-heading text-small font-semibold tracking-wide text-ink-soft uppercase">Our club mission</figcaption>
          <blockquote className="mt-4 font-heading text-h3 leading-snug font-semibold text-loyal-blue md:text-h2 md:leading-snug">
            <p>&ldquo;{club.mission}&rdquo;</p>
          </blockquote>
        </figure>
      </div>
    </Section>
  );
}
