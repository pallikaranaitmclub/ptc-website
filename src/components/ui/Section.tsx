import type { ReactNode } from "react";

type SectionProps = {
  id?: string;
  labelledBy?: string;
  tone?: "white" | "fair";
  className?: string;
  children: ReactNode;
};

/** Section rhythm from DESIGN.md: 56px vertical on mobile, 96px on desktop. */
export function Section({ id, labelledBy, tone = "white", className = "", children }: SectionProps) {
  return (
    <section
      id={id}
      aria-labelledby={labelledBy}
      className={`${tone === "fair" ? "bg-fair-gray" : "bg-white"} py-14 md:py-24 ${className}`}
    >
      <Container>{children}</Container>
    </section>
  );
}

/** Content width 1120px, gutter 16px on mobile and 24px from tablet up. */
export function Container({ className = "", children }: { className?: string; children: ReactNode }) {
  return <div className={`mx-auto w-full max-w-content px-4 md:px-6 ${className}`}>{children}</div>;
}

export function Eyebrow({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <p className={`font-heading text-small font-semibold tracking-wide uppercase ${className}`}>{children}</p>;
}
