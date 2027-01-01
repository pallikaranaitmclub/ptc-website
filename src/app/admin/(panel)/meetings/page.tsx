import type { Metadata } from "next";
import Link from "next/link";
import { T360SyncStatus } from "@/components/admin/T360";
import { ButtonLinkTo, EmptyState, Notice, PageHeading, cardClass, linkClass } from "@/components/admin/ui";
import { upcomingThenPast } from "@/lib/admin/dashboard";
import { matchT360, openRolesLine, t360WithoutSiteMeeting, t360WithoutSiteMeetingLine } from "@/lib/admin/role-board";
import type { Meeting } from "@/lib/admin/types";
import { getAwards } from "@/lib/content/club";
import { formatInIndia } from "@/lib/datetime";
import { serverNow } from "@/lib/test-clock";
import { adminPageData, readT360, readT360Roles } from "../../_lib";

export const metadata: Metadata = { title: "Meetings" };

const KIND: Record<Meeting["kind"], string> = { regular: "", milestone: "100th Milestone Meeting", contest: "Contest" };

function MeetingList({ list, label, rolesLines, flyers, winners }: { list: Meeting[]; label: string; rolesLines?: Map<string, string>; flyers?: boolean; winners?: Set<number> }) {
  return (
    <ul className="space-y-3" aria-label={label}>
      {list.map((m) => (
        <li key={m.id} className={`${cardClass} flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between`} data-testid="meeting-row">
          <div>
            <Link href={`/admin/meetings/${m.id}`} className={`${linkClass} font-heading`}>
              Meeting #{m.number}
              {m.title !== `Meeting #${m.number}` && `: ${m.title}`}
            </Link>
            <p className="text-small">
              {formatInIndia(m.startsAt, "date")}, {formatInIndia(m.startsAt, "time")}
              {KIND[m.kind] && ` · ${KIND[m.kind]}`}
            </p>
            {rolesLines?.get(m.id) && (
              <p className="text-small font-semibold text-ink" data-testid="meeting-open-roles">
                {rolesLines.get(m.id)}
              </p>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-4">
            {flyers && m.status === "published" && (
              <ButtonLinkTo href={`/admin/meetings/${m.id}/flyer`} variant="secondary">
                Flyer<span className="sr-only"> for Meeting #{m.number}</span>
              </ButtonLinkTo>
            )}
            {winners?.has(m.number) && (
              <ButtonLinkTo href={`/admin/meetings/${m.id}/winners`} variant="secondary">
                Winners flyer<span className="sr-only"> for Meeting #{m.number}</span>
              </ButtonLinkTo>
            )}
            <p className={`font-semibold ${m.status === "published" ? "text-loyal-blue" : "text-true-maroon"}`}>
              {m.status === "published" ? "Published" : "Draft, not on the website"}
            </p>
          </div>
        </li>
      ))}
    </ul>
  );
}

export default async function MeetingsPage() {
  const admin = await adminPageData();
  if (!admin) return null;
  const now = serverNow();
  const [meetings, t360, awards] = await Promise.all([admin.data.listMeetings(), readT360(admin.data), getAwards()]);
  // The past meetings with a winner the website shows get a Winners flyer button.
  const winners = new Set(awards.flatMap((a) => a.meetingNumber ?? []));
  const { upcoming, past } = upcomingThenPast(meetings, now.getTime());
  // "Open roles: X of Y" for each upcoming meeting with a T360 meeting on its India date (AC8)
  const matches = upcoming.map((m) => ({ id: m.id, match: t360.meetings ? matchT360(m.startsAt, t360.meetings) : null }));
  const t360Ids = [...new Set(matches.flatMap(({ match }) => (match?.kind === "one" ? [match.meeting.t360MeetingId] : [])))];
  const roles = t360Ids.length > 0 ? await readT360Roles(admin.data, t360Ids) : [];
  const rolesLines = new Map<string, string>();
  for (const { id, match } of matches) {
    if (match?.kind === "several") rolesLines.set(id, `T360 has ${match.count} meetings on this date`);
    if (match?.kind !== "one") continue;
    const t360Id = match.meeting.t360MeetingId;
    rolesLines.set(id, roles === null ? "Open roles could not be read right now" : openRolesLine(roles.filter((r) => r.t360MeetingId === t360Id)));
  }
  const orphans = t360.meetings ? t360WithoutSiteMeeting(t360.meetings, meetings, now) : [];
  return (
    <div className="space-y-8">
      <PageHeading title="Meetings" intro="Upcoming meetings first, then past ones. Tap a meeting to change it." action={<ButtonLinkTo href="/admin/meetings/new">Add a meeting</ButtonLinkTo>} />
      <T360SyncStatus summary={t360.summary} now={now} />
      {orphans.length > 0 && (
        <div data-testid="t360-orphans">
          <Notice tone="info">
            {orphans.map((o) => (
              <span key={o.t360MeetingId} className="block">
                {t360WithoutSiteMeetingLine(o)}
              </span>
            ))}
            <span className="block font-normal">
              {orphans.some((o) => o.siteDraft)
                ? "Add a meeting on that date here, or publish the draft, to show its roles on the website."
                : "Add a meeting on that date here to show its roles on the website."}
            </span>
          </Notice>
        </div>
      )}
      <section aria-labelledby="upcoming-title" className="space-y-3">
        <h2 id="upcoming-title" className="text-h3 font-semibold text-loyal-blue md:text-h3-lg">
          Upcoming
        </h2>
        {upcoming.length === 0 ? (
          <EmptyState action={<ButtonLinkTo href="/admin/meetings/new">Add a meeting</ButtonLinkTo>}>No upcoming meetings.</EmptyState>
        ) : (
          <MeetingList list={upcoming} label="Upcoming meetings" rolesLines={rolesLines} flyers />
        )}
      </section>
      <section aria-labelledby="past-title" className="space-y-3">
        <h2 id="past-title" className="text-h3 font-semibold text-loyal-blue md:text-h3-lg">
          Past
        </h2>
        {past.length === 0 ? <EmptyState>No past meetings yet.</EmptyState> : <MeetingList list={past} label="Past meetings" winners={winners} />}
      </section>
    </div>
  );
}
