import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { DeleteButton, ResourceForm } from "@/components/admin/ClubForms";
import { Notice, PageHeading, linkClass } from "@/components/admin/ui";
import { isUuid } from "@/lib/admin/validate";
import { deleteResource, saveResource } from "../../../_actions/resources";
import { adminPageData, one } from "../../../_lib";

export const metadata: Metadata = { title: "Edit resource" };

export default async function EditResourcePage({ params, searchParams }: PageProps<"/admin/resources/[id]">) {
  const admin = await adminPageData();
  if (!admin) return null;
  const { id } = await params;
  if (!isUuid(id)) notFound();
  const resource = await admin.data.getResource(id);
  if (!resource) notFound();
  const saved = one((await searchParams).saved);
  return (
    <div className="space-y-6">
      <p>
        <Link href="/admin/resources" className={linkClass}>
          Back to Resources
        </Link>
      </p>
      <PageHeading title="Edit resource" intro={resource.published ? "Signed-in members see this." : "Draft: only admins can see this."} />
      {saved && <Notice tone="ok">Saved.</Notice>}
      <ResourceForm key={saved ?? ""} resource={resource} action={saveResource} />
      <DeleteButton id={resource.id} action={deleteResource} what="resource" note="This removes the link from the members' page and from the admin pages. It cannot be undone." />
    </div>
  );
}
