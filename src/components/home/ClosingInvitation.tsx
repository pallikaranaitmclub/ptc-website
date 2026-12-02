import { Container } from "@/components/ui/Section";
import { CtaButtons } from "./CtaButtons";
import type { HomeData } from "./load";

export function ClosingInvitation({ data }: { data: HomeData }) {
  const { contact, schedule } = data.settings;
  return (
    <section aria-labelledby="closing-title" className="border-t border-cool-gray bg-fair-gray py-14 md:py-24">
      <Container>
        <div className="mx-auto max-w-2xl text-center">
          <h2 id="closing-title" className="text-h2 font-semibold text-loyal-blue md:text-h2-lg">
            Join us this {schedule.weekday}
          </h2>
          <p className="mt-4">
            Come as our guest, see a meeting from start to finish and meet the members. Please arrive by {schedule.arriveBy}.
          </p>
          <div className="mt-8 flex justify-center">
            <CtaButtons whatsappUrl={data.whatsappUrl} />
          </div>
          <p className="mt-8 text-ink-soft">
            Questions? Call or message {contact.name}, {contact.role}, on{" "}
            <a href={data.telUrl} className="font-semibold whitespace-nowrap text-loyal-blue underline underline-offset-4 hover:no-underline">
              {contact.phoneDisplay}
            </a>
            .
          </p>
        </div>
      </Container>
    </section>
  );
}
