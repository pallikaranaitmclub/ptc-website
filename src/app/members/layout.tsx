import type { Metadata } from "next";
import { Container } from "@/components/ui/Section";

// Member pages read the session on every request, so they block instead of
// prerendering (node_modules/next/dist/docs/01-app/03-api-reference/03-file-conventions/02-route-segment-config/instant.md).
export const instant = false;

export const metadata: Metadata = {
  robots: { index: false, follow: false, nocache: true, googleBot: { index: false, follow: false } },
};

/** Member pages: the public header and footer, one narrow column (mobile first). */
export default function MembersLayout({ children }: LayoutProps<"/members">) {
  return (
    <Container className="py-10 md:py-16">
      <div className="mx-auto max-w-xl">{children}</div>
    </Container>
  );
}
