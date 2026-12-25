import type { Metadata } from "next";
import Link from "next/link";
import { ResourceForm } from "@/components/admin/ClubForms";
import { PageHeading, linkClass } from "@/components/admin/ui";
import { saveResource } from "../../../_actions/resources";
import { adminPageData } from "../../../_lib";

export const metadata: Metadata = { title: "Add a resource" };

export default async function NewResourcePage() {
  const admin = await adminPageData();
  if (!admin) return null;
  return (
    <div className="space-y-6">
      <p>
        <Link href="/admin/resources" className={linkClass}>
          Back to Resources
        </Link>
      </p>
      <PageHeading title="Add a resource" intro="A new resource goes to the end of its group. Move it on the Resources page." />
      <ResourceForm resource={null} action={saveResource} />
    </div>
  );
}
