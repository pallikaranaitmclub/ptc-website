import type { Metadata } from "next";
import { Container } from "@/components/ui/Section";

// The room reads its code from the URL and the visitor's cookies on every
// request, so it blocks instead of prerendering (see src/app/members/layout.tsx).
export const instant = false;

export const metadata: Metadata = {
  robots: { index: false, follow: false, nocache: true, googleBot: { index: false, follow: false } },
};

/** Meeting rooms (/m/<code>): the public header and footer, one narrow column for phones. */
export default function RoomLayout({ children }: LayoutProps<"/m">) {
  return (
    <Container className="py-8 md:py-16">
      <div className="mx-auto max-w-xl">{children}</div>
    </Container>
  );
}
