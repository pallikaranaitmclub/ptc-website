import Image from "next/image";
import Link from "next/link";
import { FOOTER_STATEMENTS, LOGO } from "@/content/brand";
import { Container } from "@/components/ui/Section";
import type { SiteSettings } from "@/lib/content/types";
import { MORE_ITEMS, NAV_ITEMS } from "./nav-items";

export function Footer({ settings }: { settings: SiteSettings }) {
  const { club, links, social } = settings;
  const socialLinks: [string, string][] = [];
  for (const [name, href] of [
    ["Facebook", social.facebook],
    ["Instagram", social.instagram],
    ["LinkedIn", social.linkedin],
    ["WhatsApp channel", social.whatsappChannel],
    ["YouTube", social.youtube],
  ] as const) {
    if (href) socialLinks.push([name, href]);
  }
  const linkClass = "inline-flex min-h-11 items-center font-semibold text-white underline underline-offset-4 hover:no-underline";
  return (
    <footer className="bg-loyal-blue text-white print:bg-white print:text-ink">
      <Container className="py-14 md:py-16">
        <div className="flex flex-col gap-8 lg:flex-row lg:items-start lg:justify-between">
          <div className="flex flex-col gap-6 sm:flex-row sm:items-center">
            <Image
              src={LOGO.white.src}
              alt={LOGO.alt}
              width={96}
              height={Math.round((96 * LOGO.white.height) / LOGO.white.width)}
              unoptimized
              className="h-auto w-24 shrink-0 print:hidden"
            />
            <div>
              <p className="font-heading text-h3 font-semibold">{club.name}</p>
              <p className="mt-1 text-small">
                <span className="whitespace-nowrap">Club {club.number}</span> · <span className="whitespace-nowrap">District {club.district}</span> ·{" "}
                <span className="whitespace-nowrap">Division {club.division}</span> · <span className="whitespace-nowrap">Area {club.area}</span>
              </p>
            </div>
          </div>
          <ul className="grid grid-cols-2 gap-x-6 gap-y-1 md:max-w-md print:hidden" aria-label="Club pages">
            {[...NAV_ITEMS.slice(1), ...MORE_ITEMS].map((item) => (
              <li key={item.href}>
                <Link className={linkClass} href={item.href}>
                  {item.label}
                </Link>
              </li>
            ))}
          </ul>
          <ul className="flex shrink-0 flex-col items-start gap-1 print:hidden" aria-label="Useful links">
            <li>
              <a className={`${linkClass} whitespace-nowrap`} href={links.toastmasters}>
                Toastmasters International
              </a>
            </li>
            <li>
              <a className={linkClass} href={links.district}>
                District {club.district}
              </a>
            </li>
            {socialLinks.map(([name, href]) => (
              <li key={name}>
                <a className={linkClass} href={href}>
                  {name}
                </a>
              </li>
            ))}
            <li>
              <Link className={linkClass} href="/privacy">
                Privacy
              </Link>
            </li>
            <li>
              <Link className={linkClass} href="/members/login">
                Member login
              </Link>
            </li>
          </ul>
        </div>
        <div className="mt-10 space-y-4 border-t border-white/40 pt-8 text-small print:border-cool-gray">
          {FOOTER_STATEMENTS.map((statement) => (
            <p key={statement.slice(0, 40)}>{statement}</p>
          ))}
        </div>
      </Container>
    </footer>
  );
}
