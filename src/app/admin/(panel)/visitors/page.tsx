import type { Metadata } from "next";
import { PageHeading } from "@/components/admin/ui";
import { VisitorsView } from "@/components/admin/VisitorsView";
import { adminErrorMessage } from "@/lib/admin/messages";
import type { VisitorStats } from "@/lib/admin/types";
import { parseRange, rangeDates } from "@/lib/admin/visitors";
import { serverNow } from "@/lib/test-clock";
import { adminPageData, one } from "../../_lib";

export const metadata: Metadata = { title: "Visitors" };

/** Visitor stats for admins only: adminPageData sends a signed-out visitor to the login page and shows nothing to a non-admin. */
export default async function VisitorsPage({ searchParams }: PageProps<"/admin/visitors">) {
  const admin = await adminPageData();
  if (!admin) return null;
  const range = parseRange(one((await searchParams).range));
  const { from, to } = rangeDates(range, serverNow());
  let stats: VisitorStats | null = null;
  let error: string | null = null;
  try {
    stats = await admin.data.visitorStats(from, to);
  } catch (e) {
    error = adminErrorMessage(e);
  }

  return (
    <div className="space-y-8">
      <PageHeading
        title="Visitors"
        intro="How many people open the public website, which pages they read, where they came from, and how many go on to register, write or RSVP. Counted without cookies. Admin pages are never counted."
      />
      <VisitorsView range={range} stats={stats} error={error} />
    </div>
  );
}
