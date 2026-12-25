import type { Metadata } from "next";
import Link from "next/link";
import { ButtonLinkTo, EmptyState, Notice, PageHeading, cardClass, linkClass } from "@/components/admin/ui";
import { AWARD_CATEGORIES } from "@/lib/admin/validate";
import type { AwardCategory } from "@/lib/admin/types";
import { formatCalendarDate } from "@/lib/datetime";
import { adminPageData, one } from "../../_lib";

export const metadata: Metadata = { title: "Awards" };

const chip = (active: boolean) =>
  `inline-flex min-h-11 items-center rounded-button border-2 border-loyal-blue px-4 font-heading text-small font-semibold ${
    active ? "bg-loyal-blue text-white" : "bg-white text-loyal-blue"
  }`;

export default async function AwardsPage({ searchParams }: PageProps<"/admin/awards">) {
  const admin = await adminPageData();
  if (!admin) return null;
  const params = await searchParams;
  const type = AWARD_CATEGORIES.find((c) => c.value === one(params.type))?.value ?? null;
  const awards = (await admin.data.listAwards()).filter((a) => type === null || a.category === type);
  const label = (c: AwardCategory) => AWARD_CATEGORIES.find((x) => x.value === c)?.label ?? c;
  return (
    <div className="space-y-8">
      <PageHeading
        title="Awards"
        intro="Meeting awards, contest results and Pathways achievements for the Wall of Fame. Winners saved after a meeting's vote show there by themselves once the meeting is over, so they are not in this list."
        action={<ButtonLinkTo href="/admin/awards/new">Add an award</ButtonLinkTo>}
      />
      {one(params.deleted) && <Notice tone="ok">Deleted. It is no longer on the website.</Notice>}
      <nav aria-label="Show awards">
        <ul className="flex flex-wrap gap-2">
          <li>
            <Link href="/admin/awards" aria-current={type === null ? "page" : undefined} className={chip(type === null)}>
              All
            </Link>
          </li>
          {AWARD_CATEGORIES.map((c) => (
            <li key={c.value}>
              <Link href={`/admin/awards?type=${c.value}`} aria-current={type === c.value ? "page" : undefined} className={chip(type === c.value)}>
                {c.label}
              </Link>
            </li>
          ))}
        </ul>
      </nav>
      {awards.length === 0 ? (
        <EmptyState action={<ButtonLinkTo href="/admin/awards/new">Add an award</ButtonLinkTo>}>No awards here yet.</EmptyState>
      ) : (
        <ul className="space-y-3" aria-label="Awards">
          {awards.map((a) => (
            <li key={a.id} className={`${cardClass} flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between`} data-testid="award-row">
              <div>
                <Link href={`/admin/awards/${a.id}`} className={`${linkClass} font-heading`}>
                  {a.title}: {a.personName ?? "Unknown person"}
                </Link>
                <p className="text-small">
                  {label(a.category)} · {formatCalendarDate(a.awardedOn, "dayMonthYear")}
                  {a.meetingNumber !== null && ` · Meeting #${a.meetingNumber}`}
                </p>
              </div>
              <p className={`font-semibold ${a.published ? "text-loyal-blue" : "text-true-maroon"}`}>{a.published ? "On the website" : "Draft, not on the website"}</p>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
