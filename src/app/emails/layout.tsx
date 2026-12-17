import type { Metadata } from "next";
import { Container } from "@/components/ui/Section";

// The stop page reads its token from the URL on every request, so it blocks
// instead of prerendering (see src/app/members/layout.tsx).
export const instant = false;

export const metadata: Metadata = {
  robots: { index: false, follow: false, nocache: true, googleBot: { index: false, follow: false } },
};

/** Email links: the public header and footer, one narrow column (mobile first). */
export default function EmailsLayout({ children }: LayoutProps<"/emails">) {
  return (
    <Container className="py-10 md:py-16">
      <div className="mx-auto max-w-xl">{children}</div>
    </Container>
  );
}
