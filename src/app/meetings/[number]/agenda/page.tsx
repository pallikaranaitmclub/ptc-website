import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { AgendaList } from "@/components/club/AgendaList";
import { PageHero } from "@/components/club/PageHero";
import { PrintButton } from "@/components/club/PrintButton";
import { VisitInvite } from "@/components/club/VisitInvite";
import { h2Class, linkClass } from "@/components/club/styles";
import { Section } from "@/components/ui/Section";
import { getSiteSettings } from "@/lib/content";
import { getMeetingAgenda } from "@/lib/content/agenda";
import { getMeetingNumbers } from "@/lib/content/club";
import { formatInIndia } from "@/lib/datetime";
import { pageMetadata } from "@/lib/page-metadata";
import { buildAgenda } from "@/lib/roles/agenda";

/**
 * The agenda of a meeting booked on the website (spec "Meeting agenda from
 * booked roles"), built from its role slots as they are now: no publish
 * step. Names follow the consent rule (public_meeting_agenda). A meeting
 * booked in T360, a draft or an unknown number is not found (404); the
 * meeting page links T360 meetings to T360's own agenda.
 */
export const instant = false;

export async function generateStaticParams(): Promise<{ number: string }[]> {
  const numbers = await getMeetingNumbers();
  return numbers.length > 0 ? numbers.map((n) => ({ number: String(n) })) : [{ number: "0" }];
}

function meetingNumber(raw: string): number | null {
  return /^[1-9]\d{0,5}$/.test(raw) ? Number(raw) : null;
}

async function load(raw: string) {
  const number = meetingNumber(raw);
  return number === null ? null : getMeetingAgenda(number);
}

export async function generateMetadata({ params }: PageProps<"/meetings/[number]/agenda">): Promise<Metadata> {
  const meeting = await load((await params).number);
  if (!meeting) return { title: "Agenda not found", robots: { index: false } };
  return pageMetadata({
    title: `Meeting #${meeting.number} agenda`,
    description: `The agenda of Meeting #${meeting.number} of Pallikaranai Toastmasters Club, ${formatInIndia(meeting.startsAt, "date")}: who speaks, evaluates and leads each part.`,
    path: `/meetings/${meeting.number}/agenda`,
  });
}

export default async function MeetingAgendaPage({ params }: PageProps<"/meetings/[number]/agenda">) {
  const meeting = await load((await params).number);
  if (!meeting) notFound();
  const settings = await getSiteSettings();
  const agenda = buildAgenda({ startsAt: meeting.startsAt, theme: meeting.theme, slots: meeting.slots, plan: meeting.plan });
  const hasTitle = meeting.title !== `Meeting #${meeting.number}`;
  return (
    <>
      <PageHero id="agenda-page-title" eyebrow="Meeting agenda" title={`Meeting #${meeting.number} agenda`}>
        {hasTitle && <p className="font-semibold">{meeting.title}</p>}
        <p>
          {formatInIndia(meeting.startsAt, "date")}, {formatInIndia(meeting.startsAt, "time", meeting.endsAt ?? undefined)}
        </p>
        {meeting.theme && <p>Theme: {meeting.theme}</p>}
      </PageHero>

      <Section labelledBy="agenda-title">
        <h2 id="agenda-title" className={h2Class}>
          Agenda
        </h2>
        <p className="mt-2 text-ink-soft">Times are in {settings.schedule.timeZoneLabel}. The agenda follows the roles booked on the website, so it may still change.</p>
        <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:items-center print:hidden">
          <PrintButton />
          <Link href={`/meetings/${meeting.number}`} className={`${linkClass} inline-flex min-h-11 items-center`}>
            Back to Meeting #{meeting.number}
          </Link>
        </div>
        <div className="mt-8">
          <AgendaList items={agenda.items} />
        </div>
      </Section>

      <div className="print:hidden">
        <VisitInvite settings={settings} />
      </div>
    </>
  );
}
