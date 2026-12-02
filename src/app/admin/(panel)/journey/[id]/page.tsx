import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { DeleteButton, MilestoneForm } from "@/components/admin/ClubForms";
import { Notice, PageHeading, linkClass } from "@/components/admin/ui";
import { isUuid } from "@/lib/admin/validate";
import { deleteMilestone, saveMilestone } from "../../../_actions/club";
import { adminPageData, one } from "../../../_lib";

export const metadata: Metadata = { title: "Edit milestone" };

export default async function EditMilestonePage({ params, searchParams }: PageProps<"/admin/journey/[id]">) {
  const admin = await adminPageData();
  if (!admin) return null;
  const { id } = await params;
  if (!isUuid(id)) notFound();
  const milestone = await admin.data.getMilestone(id);
  if (!milestone) notFound();
  const saved = one((await searchParams).saved);
  return (
    <div className="space-y-6">
      <p>
        <Link href="/admin/journey" className={linkClass}>
          Back to the journey
        </Link>
      </p>
      <PageHeading title={milestone.title} intro={milestone.published ? "On the website (Our journey)." : "Draft: only admins can see this milestone."} />
      {saved && (
        <Notice tone="ok">
          Saved.{" "}
          <Link href="/journey" className={linkClass}>
            See Our journey
          </Link>
        </Notice>
      )}
      <MilestoneForm key={saved ?? ""} milestone={milestone} action={saveMilestone} />
      <DeleteButton id={milestone.id} action={deleteMilestone} what="milestone" />
    </div>
  );
}
