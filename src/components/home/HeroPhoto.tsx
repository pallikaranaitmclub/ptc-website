import { Container } from "@/components/ui/Section";
import { PhotoPlaceholder } from "@/components/ui/PhotoPlaceholder";
import { CtaButtons } from "./CtaButtons";
import type { HomeData } from "./load";

/** Hero B, "Photo first": light hero with a large photo and a maroon accent. */
export function HeroPhoto({ data }: { data: HomeData }) {
  return (
    <section aria-labelledby="hero-title" className="bg-white py-10 md:py-24">
      <Container className="grid items-center gap-8 md:grid-cols-2 md:gap-12">
        <PhotoPlaceholder aspect="aspect-[4/3]" className="md:order-2" />
        <div>
          <div aria-hidden="true" className="h-1 w-16 rounded-full bg-true-maroon" />
          <p className="mt-6 font-heading text-small font-semibold tracking-wide text-true-maroon uppercase">
            Public speaking in Pallikaranai, Chennai
          </p>
          <h1 id="hero-title" className="mt-3 text-h1 font-bold text-loyal-blue md:text-h1-lg">
            {data.settings.club.name}
          </h1>
          <p className="mt-6 max-w-xl text-ink md:text-h3-lg md:leading-normal">
            A friendly public speaking club in Pallikaranai, Chennai. Come to a Sunday meeting as our guest.
          </p>
          <div className="mt-8">
            <CtaButtons whatsappUrl={data.whatsappUrl} />
          </div>
        </div>
      </Container>
    </section>
  );
}
