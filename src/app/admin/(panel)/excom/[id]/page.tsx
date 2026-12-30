import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { DeleteButton, OfficerForm } from "@/components/admin/ClubForms";
import { Notice, PageHeading, linkClass } from "@/components/admin/ui";
import { isUuid } from "@/lib/admin/validate";
import { termName } from "@/lib/content/officer-terms";
import { deleteOfficer, saveOfficer } from "../../../_actions/club";
import { adminPageData, one } from "../../../_lib";

export const metadata: Metadata = { title: "Edit officer" };

export default async function EditOfficerPage({ params, searchParams }: PageProps<"/admin/excom/[id]">) {
  const admin = await adminPageData();
  if (!admin) return null;
  const { id } = await params;
  if (!isUuid(id)) notFound();
  const [officer, people] = await Promise.all([admin.data.getOfficer(id), admin.data.listPeople()]);
  if (!officer) notFound();
  const saved = one((await searchParams).saved);
  return (
    <div className="space-y-6">
      <p>
        <Link href="/admin/excom" className={linkClass}>
          Back to ExCom
        </Link>
      </p>
      <PageHeading title={`${officer.role}, ${termName(officer.termLabel)}`} intro="Phone, email and photo follow the person's switches on the People page." />
      {saved && (
        <Notice tone="ok">
          Saved.{" "}
          <Link href="/excom" className={linkClass}>
            See Our ExCom
          </Link>
        </Notice>
      )}
      <OfficerForm
        key={saved ?? ""}
        officer={officer}
        action={saveOfficer}
        defaultTerm={officer.termLabel}
        people={people.map((p) => ({ id: p.id, fullName: p.fullName, isPublic: p.consentProfile }))}
      />
      <DeleteButton id={officer.id} action={deleteOfficer} what="officer" />
    </div>
  );
}
