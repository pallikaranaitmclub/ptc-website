import { Container } from "@/components/ui/Section";
import { CtaButtons } from "./CtaButtons";
import type { HomeData } from "./load";
import { NextMeetingCard } from "./NextMeetingCard";

/** Hero A, "Blue invitation": loyal-blue block, the meeting card overlaps its lower edge. */
export function HeroBlue({ data }: { data: HomeData }) {
  const { settings } = data;
  return (
    <>
      <section aria-labelledby="hero-title" className="bg-loyal-blue pt-14 pb-32 text-white md:pt-24 md:pb-40">
        <Container>
          <div className="max-w-4xl">
            <p className="font-heading text-small font-semibold tracking-wide text-happy-yellow uppercase">
              Every {settings.schedule.weekday} · {data.scheduleTime} · Pallikaranai, Chennai
            </p>
            <h1 id="hero-title" className="mt-4 text-h1 font-bold md:text-h1-lg">
              {settings.club.name}
            </h1>
            <p className="mt-6 max-w-2xl text-body md:text-h3-lg md:leading-normal">
              A friendly public speaking and leadership club in Pallikaranai, Chennai, near Velachery, Medavakkam and OMR. Come to a Sunday meeting as our guest.
            </p>
            <div className="mt-8">
              <CtaButtons whatsappUrl={data.whatsappUrl} onBlue />
            </div>
          </div>
        </Container>
      </section>
      <Container className="relative -mt-20 md:-mt-24">
        <NextMeetingCard data={data} />
      </Container>
    </>
  );
}
