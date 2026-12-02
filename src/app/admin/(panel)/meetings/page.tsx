import type { Metadata } from "next";
import Link from "next/link";
import { ButtonLinkTo, EmptyState, PageHeading, cardClass, linkClass } from "@/components/admin/ui";
import { upcomingThenPast } from "@/lib/admin/dashboard";
import type { Meeting } from "@/lib/admin/types";
import { formatInIndia } from "@/lib/datetime";
import { serverNow } from "@/lib/test-clock";
import { adminPageData } from "../../_lib";

export const metadata: Metadata = { title: "Meetings" };

const KIND: Record<Meeting["kind"], string> = { regular: "", milestone: "100th Milestone Meeting", contest: "Contest" };

function MeetingList({ list, label }: { list: Meeting[]; label: string }) {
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
          </div>
          <p className={`font-semibold ${m.status === "published" ? "text-loyal-blue" : "text-true-maroon"}`}>
            {m.status === "published" ? "Published" : "Draft, not on the website"}
          </p>
        </li>
      ))}
    </ul>
  );
}

export default async function MeetingsPage() {
  const admin = await adminPageData();
  if (!admin) return null;
  const meetings = await admin.data.listMeetings();
  const { upcoming, past } = upcomingThenPast(meetings, serverNow().getTime());
  return (
    <div className="space-y-8">
      <PageHeading title="Meetings" intro="Upcoming meetings first, then past ones. Tap a meeting to change it." action={<ButtonLinkTo href="/admin/meetings/new">Add a meeting</ButtonLinkTo>} />
      <section aria-labelledby="upcoming-title" className="space-y-3">
        <h2 id="upcoming-title" className="text-h3 font-semibold text-loyal-blue md:text-h3-lg">
          Upcoming
        </h2>
        {upcoming.length === 0 ? (
          <EmptyState action={<ButtonLinkTo href="/admin/meetings/new">Add a meeting</ButtonLinkTo>}>No upcoming meetings.</EmptyState>
        ) : (
          <MeetingList list={upcoming} label="Upcoming meetings" />
        )}
      </section>
      <section aria-labelledby="past-title" className="space-y-3">
        <h2 id="past-title" className="text-h3 font-semibold text-loyal-blue md:text-h3-lg">
          Past
        </h2>
        {past.length === 0 ? <EmptyState>No past meetings yet.</EmptyState> : <MeetingList list={past} label="Past meetings" />}
      </section>
    </div>
  );
}
