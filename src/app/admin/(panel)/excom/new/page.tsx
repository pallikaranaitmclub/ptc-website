import type { Metadata } from "next";
import Link from "next/link";
import { OfficerForm } from "@/components/admin/ClubForms";
import { PageHeading, linkClass } from "@/components/admin/ui";
import { saveOfficer } from "../../../_actions/club";
import { adminPageData } from "../../../_lib";

export const metadata: Metadata = { title: "Add an officer" };

export default async function NewOfficerPage() {
  const admin = await adminPageData();
  if (!admin) return null;
  const [people, officers] = await Promise.all([admin.data.listPeople(), admin.data.listOfficers()]);
  return (
    <div className="space-y-6">
      <p>
        <Link href="/admin/excom" className={linkClass}>
          Back to ExCom
        </Link>
      </p>
      <PageHeading title="Add an officer" intro="Phone, email and photo follow the person's switches on the People page." />
      <OfficerForm
        officer={null}
        action={saveOfficer}
        defaultTerm={officers[0]?.termLabel ?? ""}
        people={people.map((p) => ({ id: p.id, fullName: p.fullName, isPublic: p.consentProfile }))}
      />
    </div>
  );
}
