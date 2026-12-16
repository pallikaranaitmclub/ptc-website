import Image from "next/image";
import Link from "next/link";
import { Suspense } from "react";
import { LOGO } from "@/content/brand";
import { Container } from "@/components/ui/Section";
import { MainNav } from "./MainNav";

/**
 * Sticky header: colour logo at 72px wide (the brand minimum) with
 * clear space on every side, the club name as text, then the menu.
 */
export function Header({ clubName }: { clubName: string }) {
  return (
    <header className="sticky top-0 z-40 border-b border-cool-gray bg-white print:static">
      <Container className="relative flex items-center justify-between gap-4 py-4">
        <Link href="/" className="flex min-w-0 items-center gap-4 rounded-button">
          <Image
            src={LOGO.color.src}
            alt={LOGO.alt}
            width={72}
            height={Math.round((72 * LOGO.color.height) / LOGO.color.width)}
            unoptimized
            priority
            className="h-auto w-18 shrink-0"
          />
          <span className="font-heading text-body leading-tight font-bold text-loyal-blue md:text-h3">{clubName}</span>
        </Link>
        {/* On a page with a dynamic URL part usePathname waits for the request, so the menu
            streams in; the public pages are static and never show the fallback. Admin pages use
            their own header (src/components/admin/AdminHeader.tsx). */}
        <Suspense fallback={<span aria-hidden="true" className="size-12 shrink-0 lg:hidden" />}>
          <MainNav />
        </Suspense>
      </Container>
    </header>
  );
}
