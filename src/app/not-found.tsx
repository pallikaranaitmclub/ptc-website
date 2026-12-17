import type { Metadata } from "next";
import { ButtonLink } from "@/components/ui/Button";
import { Container } from "@/components/ui/Section";
import { NOT_FOUND_MARKER } from "@/lib/visits/beacon";

export const metadata: Metadata = {
  title: "Page not found",
  robots: { index: false },
};

export default function NotFound() {
  return (
    <Container className="py-14 md:py-24">
      {/* The marker tells the visit beacon not to count this page (src/lib/visits/beacon.ts). */}
      <div className="max-w-2xl" {...{ [NOT_FOUND_MARKER]: "" }}>
        <p className="font-heading text-small font-semibold tracking-wide text-true-maroon uppercase">Page not found</p>
        <h1 className="mt-3 text-h1 font-bold text-loyal-blue md:text-h1-lg">Sorry, we can&rsquo;t find that page</h1>
        <p className="mt-6 text-ink-soft">
          The link may be old, or the page may not be ready yet. You are still very welcome to join us on a Sunday.
        </p>
        <div className="mt-8 flex flex-col gap-3 sm:flex-row">
          <ButtonLink href="/visit" variant="primary">
            Visit as a guest
          </ButtonLink>
          <ButtonLink href="/" variant="secondary">
            Go to the home page
          </ButtonLink>
        </div>
      </div>
    </Container>
  );
}
