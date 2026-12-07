import Link from "next/link";
import type { ReactNode } from "react";
import { h2Class } from "@/components/club/styles";
import { Section } from "@/components/ui/Section";
import type { HomeData } from "./load";

type Tile = { href: string; title: string; line: string; icon: ReactNode };

/** Simple line icons (24px, the text colour), drawn in line. Decorative: each tile's title says where it goes. */
function Icon({ children }: { children: ReactNode }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" width="28" height="28" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="shrink-0 text-loyal-blue">
      {children}
    </svg>
  );
}

function tiles(weekday: string): Tile[] {
  return [
    {
      href: "/visit",
      title: "Visit as a guest",
      line: `Tell us which ${weekday} you would like to come.`,
      icon: (
        <Icon>
          <circle cx="9" cy="8" r="4" />
          <path d="M2 21v-1a6 6 0 0 1 6-6h2a6 6 0 0 1 6 6v1M19 8v6M16 11h6" />
        </Icon>
      ),
    },
    {
      href: "/100",
      title: "100th Milestone Meeting",
      line: "Join the celebration and leave a wish.",
      icon: (
        <Icon>
          <circle cx="12" cy="9" r="6" />
          <path d="M8.5 14.5 7 22l5-3 5 3-1.5-7.5" />
        </Icon>
      ),
    },
    {
      href: "/meetings",
      title: "Meetings",
      line: "What is coming up, and recaps of past meetings.",
      icon: (
        <Icon>
          <rect x="3" y="5" width="18" height="16" rx="2" />
          <path d="M3 10h18M8 3v4M16 3v4" />
        </Icon>
      ),
    },
    {
      href: "/gallery",
      title: "Gallery",
      line: "Photos from our meetings.",
      icon: (
        <Icon>
          <rect x="3" y="4" width="18" height="16" rx="2" />
          <circle cx="9" cy="10" r="2" />
          <path d="m21 17-5-5-9 8" />
        </Icon>
      ),
    },
    {
      href: "/new-to-toastmasters",
      title: "New to Toastmasters",
      line: "Answers to the questions guests often ask.",
      icon: (
        <Icon>
          <circle cx="12" cy="12" r="9" />
          <path d="M9.5 9a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6V14M12 17.5v.01" />
        </Icon>
      ),
    },
    {
      href: "/contact",
      title: "Contact",
      line: "Send the club a message.",
      icon: (
        <Icon>
          <rect x="3" y="5" width="18" height="14" rx="2" />
          <path d="m3 7 9 6 9-6" />
        </Icon>
      ),
    },
  ];
}

/** "Where would you like to go next?": six tiles, two columns on phones, three from 768px. Each tile is one link, not a card in a card. */
export function QuickLinks({ data }: { data: HomeData }) {
  return (
    <Section labelledBy="quick-links-title">
      <h2 id="quick-links-title" className={h2Class}>
        Where would you like to go next?
      </h2>
      <ul className="mt-8 grid grid-cols-2 gap-3 md:grid-cols-3 md:gap-4">
        {tiles(data.settings.schedule.weekday).map((t) => (
          <li key={t.href}>
            <Link
              href={t.href}
              className="group flex h-full min-h-12 flex-col gap-2 rounded-card border border-cool-gray bg-white p-4 hover:border-loyal-blue md:flex-row md:gap-4 md:p-5"
            >
              {t.icon}
              <span>
                <span className="block font-heading font-semibold text-loyal-blue underline-offset-4 group-hover:underline md:text-h3-lg">{t.title}</span>
                <span className="mt-1 block text-small text-ink-soft">{t.line}</span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </Section>
  );
}
