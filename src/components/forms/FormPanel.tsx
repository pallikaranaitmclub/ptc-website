import type { ReactNode } from "react";

/** A form's section heading and the short line under it. */
export type FormFrame = {
  /** The id the section's aria-labelledby points at. The thank-you reuses it. */
  headingId: string;
  heading: string;
  intro?: ReactNode;
};

const HEADING = "text-h2 font-semibold text-loyal-blue md:text-h2-lg";
const CARD = "rounded-card border border-cool-gray bg-white p-4 sm:p-8";

/**
 * The heading, intro and white card around a public form. While the form is
 * shown the heading and intro sit above the card. After a successful send
 * (done) they are hidden, so no form heading is left hanging above the
 * thank-you; the thank-you heading takes the same id (thanksHeadingProps).
 */
export function FormPanel({ headingId, heading, intro, done = false, children }: FormFrame & { done?: boolean; children: ReactNode }) {
  if (done) return <div className={CARD}>{children}</div>;
  return (
    <>
      <h2 id={headingId} className={HEADING}>
        {heading}
      </h2>
      {intro && <p className="mt-4 text-ink-soft">{intro}</p>}
      <div className={`mt-8 ${CARD}`}>{children}</div>
    </>
  );
}

/** Props for the thank-you heading: an h2 named like the section, styled as before. */
export function thanksHeadingProps(frame: FormFrame) {
  return { id: frame.headingId, className: "text-h3 font-semibold text-loyal-blue md:text-h3-lg" } as const;
}
