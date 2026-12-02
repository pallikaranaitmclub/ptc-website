import type { Metadata } from "next";
import Link from "next/link";
import { MilestoneForm } from "@/components/admin/ClubForms";
import { PageHeading, linkClass } from "@/components/admin/ui";
import { saveMilestone } from "../../../_actions/club";
import { adminPageData } from "../../../_lib";

export const metadata: Metadata = { title: "Add a milestone" };

export default async function NewMilestonePage() {
  const admin = await adminPageData();
  if (!admin) return null;
  return (
    <div className="space-y-6">
      <p>
        <Link href="/admin/journey" className={linkClass}>
          Back to the journey
        </Link>
      </p>
      <PageHeading title="Add a milestone" />
      <MilestoneForm milestone={null} action={saveMilestone} />
    </div>
  );
}
