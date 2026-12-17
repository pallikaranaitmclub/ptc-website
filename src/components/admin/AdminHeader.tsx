import Image from "next/image";
import Link from "next/link";
import { LOGO } from "@/content/brand";
import { Container } from "@/components/ui/Section";
import { viewWebsiteClass } from "./header-classes";

/**
 * The header of every admin page: the colour logo at 72px wide (the brand
 * minimum) with clear space, "Club admin" as text, then either the admin menu
 * (signed-in admins: `menu`) or just a link back to the website. The public
 * site menu is never shown here, so a phone has one menu button at most.
 */
export function AdminHeader({ menu }: { menu?: React.ReactNode }) {
  return (
    <header className="sticky top-0 z-40 border-b border-cool-gray bg-white print:hidden">
      <Container className="relative flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-4">
        <Link href="/admin" className="flex min-w-0 items-center gap-4 rounded-button">
          <Image
            src={LOGO.color.src}
            alt={LOGO.alt}
            width={72}
            height={Math.round((72 * LOGO.color.height) / LOGO.color.width)}
            unoptimized
            priority
            className="h-auto w-18 shrink-0"
          />
          <span className="font-heading text-body leading-tight font-bold text-loyal-blue md:text-h3">Club admin</span>
        </Link>
        {menu ?? (
          <Link href="/" className={viewWebsiteClass}>
            View website
          </Link>
        )}
      </Container>
    </header>
  );
}
