import type { Metadata } from "next";
import Link from "next/link";
import { AwardForm } from "@/components/admin/ClubForms";
import { PageHeading, linkClass } from "@/components/admin/ui";
import { saveAward } from "../../../_actions/club";
import { adminPageData } from "../../../_lib";

export const metadata: Metadata = { title: "Add an award" };

export default async function NewAwardPage() {
  const admin = await adminPageData();
  if (!admin) return null;
  const people = await admin.data.listPeople();
  return (
    <div className="space-y-6">
      <p>
        <Link href="/admin/awards" className={linkClass}>
          Back to awards
        </Link>
      </p>
      <PageHeading title="Add an award" />
      <AwardForm award={null} action={saveAward} people={people.map((p) => ({ id: p.id, fullName: p.fullName, isPublic: p.consentProfile }))} />
    </div>
  );
}
