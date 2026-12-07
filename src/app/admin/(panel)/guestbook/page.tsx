import type { Metadata } from "next";
import Link from "next/link";
import { WishReview } from "@/components/admin/WishReview";
import { PageHeading } from "@/components/admin/ui";
import { formatInIndia } from "@/lib/datetime";
import type { GuestbookStatus } from "@/lib/admin/types";
import { setWishStatus } from "../../_actions/inbox";
import { adminPageData, one } from "../../_lib";

export const metadata: Metadata = { title: "Guestbook" };

const TABS: { status: GuestbookStatus; label: string }[] = [
  { status: "pending", label: "Waiting" },
  { status: "approved", label: "Approved" },
  { status: "rejected", label: "Rejected" },
];

export default async function GuestbookAdminPage({ searchParams }: PageProps<"/admin/guestbook">) {
  const admin = await adminPageData();
  if (!admin) return null;
  const tabParam = one((await searchParams).tab);
  const tab = TABS.find((t) => t.status === tabParam)?.status ?? "pending";
  const [wishes, counts] = await Promise.all([admin.data.listWishes(tab), admin.data.counts()]);
  const dates = Object.fromEntries(wishes.map((w) => [w.id, `${formatInIndia(w.createdAt, "shortDate")}, ${formatInIndia(w.createdAt, "time")}`]));

  return (
    <div className="space-y-6">
      <PageHeading
        title="Guestbook"
        intro="Wishes show on the website only after an admin approves them. Approve wishes that are kind and about the club; reject anything else."
      />
      <nav aria-label="Guestbook lists">
        <ul className="flex flex-wrap gap-2">
          {TABS.map((t) => (
            <li key={t.status}>
              <Link
                href={t.status === "pending" ? "/admin/guestbook" : `/admin/guestbook?tab=${t.status}`}
                aria-current={t.status === tab ? "page" : undefined}
                className={`inline-flex min-h-12 items-center rounded-button border-2 px-4 font-heading font-semibold ${
                  t.status === tab ? "border-loyal-blue bg-loyal-blue text-white" : "border-loyal-blue bg-white text-loyal-blue"
                }`}
              >
                {t.label}
                {t.status === "pending" && ` (${counts.pendingWishes})`}
              </Link>
            </li>
          ))}
        </ul>
      </nav>
      <WishReview key={tab} wishes={wishes} tab={tab} action={setWishStatus} dates={dates} />
    </div>
  );
}
