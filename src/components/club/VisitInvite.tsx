import { ButtonLink } from "@/components/ui/Button";
import { Container } from "@/components/ui/Section";
import type { SiteSettings } from "@/lib/content/types";

/** The closing invitation on every club page: come as a guest this Sunday. */
export function VisitInvite({ settings, id = "invite-title" }: { settings: SiteSettings; id?: string }) {
  const { schedule } = settings;
  return (
    <section aria-labelledby={id} className="border-t border-cool-gray bg-fair-gray py-14 md:py-24">
      <Container>
        <div className="mx-auto max-w-2xl text-center">
          <h2 id={id} className="text-h2 font-semibold text-loyal-blue md:text-h2-lg">
            Join us this {schedule.weekday}
          </h2>
          <p className="mt-4">
            Guests are welcome every {schedule.weekday}, {schedule.startTime} to {schedule.endTime}. Please arrive by {schedule.arriveBy}.
          </p>
          <div className="mt-8 flex justify-center">
            <ButtonLink href="/visit" variant="primary">
              Visit as a guest
            </ButtonLink>
          </div>
        </div>
      </Container>
    </section>
  );
}
