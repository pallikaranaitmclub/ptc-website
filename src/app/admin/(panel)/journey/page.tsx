import type { Metadata } from "next";
import Link from "next/link";
import { ButtonLinkTo, EmptyState, Notice, PageHeading, cardClass, linkClass } from "@/components/admin/ui";
import { formatCalendarDate } from "@/lib/datetime";
import { adminPageData, one } from "../../_lib";

export const metadata: Metadata = { title: "Journey" };

export default async function JourneyAdminPage({ searchParams }: PageProps<"/admin/journey">) {
  const admin = await adminPageData();
  if (!admin) return null;
  const milestones = await admin.data.listMilestones();
  const deleted = one((await searchParams).deleted);
  return (
    <div className="space-y-8">
      <PageHeading
        title="Journey"
        intro="The milestones on the Our journey page, oldest first. Until you add one, the page shows the charter, the two club contests and the 100th Milestone Meeting."
        action={<ButtonLinkTo href="/admin/journey/new">Add a milestone</ButtonLinkTo>}
      />
      {deleted && <Notice tone="ok">Deleted. It is no longer on the website.</Notice>}
      {milestones.length === 0 ? (
        <EmptyState action={<ButtonLinkTo href="/admin/journey/new">Add a milestone</ButtonLinkTo>}>No milestones saved yet.</EmptyState>
      ) : (
        <ol className="space-y-3" aria-label="Milestones">
          {milestones.map((m) => (
            <li key={m.id} className={`${cardClass} flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between`} data-testid="milestone-row">
              <div>
                <Link href={`/admin/journey/${m.id}`} className={`${linkClass} font-heading`}>
                  {m.title}
                </Link>
                <p className="text-small">
                  {formatCalendarDate(m.happenedOn, "dayMonthYear")}
                  {m.meetingNumber !== null && ` · Meeting #${m.meetingNumber}`}
                </p>
              </div>
              <p className={`font-semibold ${m.published ? "text-loyal-blue" : "text-true-maroon"}`}>{m.published ? "On the website" : "Draft, not on the website"}</p>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
