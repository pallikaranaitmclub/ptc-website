import type { ReactNode } from "react";
import { Container, Eyebrow } from "@/components/ui/Section";

/** The blue band at the top of an inner page: eyebrow, the page's one H1, a short intro, then the maroon and yellow rule. */
export function PageHero({ id, eyebrow, title, children }: { id: string; eyebrow: string; title: string; children?: ReactNode }) {
  return (
    <>
      <section aria-labelledby={id} className="bg-loyal-blue py-14 text-white md:py-24 print:bg-white print:py-4 print:text-ink">
        <Container>
          <Eyebrow className="text-happy-yellow print:text-true-maroon">{eyebrow}</Eyebrow>
          <h1 id={id} className="mt-4 text-h1 font-bold md:text-h1-lg">
            {title}
          </h1>
          {children && <div className="mt-6 max-w-2xl text-body md:text-h3-lg md:leading-normal">{children}</div>}
        </Container>
      </section>
      <div aria-hidden="true" className="flex h-2 print:hidden">
        <div className="flex-3 bg-true-maroon" />
        <div className="flex-1 bg-happy-yellow" />
      </div>
    </>
  );
}
