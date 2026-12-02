import type { Metadata } from "next";
import Link from "next/link";
import { PersonForm } from "@/components/admin/PersonForm";
import { PageHeading, linkClass } from "@/components/admin/ui";
import { savePerson } from "../../../_actions/people";
import { adminPageData } from "../../../_lib";

export const metadata: Metadata = { title: "Add a person" };

export default async function NewPersonPage() {
  const admin = await adminPageData();
  if (!admin) return null;
  return (
    <div className="space-y-6">
      <p>
        <Link href="/admin/people" className={linkClass}>
          Back to people
        </Link>
      </p>
      <PageHeading title="Add a person" />
      <PersonForm person={null} action={savePerson} />
    </div>
  );
}
