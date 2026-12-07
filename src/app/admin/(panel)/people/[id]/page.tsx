import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { PersonForm } from "@/components/admin/PersonForm";
import { Notice, PageHeading, linkClass } from "@/components/admin/ui";
import { isUuid } from "@/lib/admin/validate";
import { savePerson } from "../../../_actions/people";
import { adminPageData, one } from "../../../_lib";

export const metadata: Metadata = { title: "Edit person" };

export default async function EditPersonPage({ params, searchParams }: PageProps<"/admin/people/[id]">) {
  const admin = await adminPageData();
  if (!admin) return null;
  const { id } = await params;
  if (!isUuid(id)) notFound();
  const person = await admin.data.getPerson(id);
  if (!person) notFound();
  const saved = one((await searchParams).saved) === "1";
  return (
    <div className="space-y-6">
      <p>
        <Link href="/admin/people" className={linkClass}>
          Back to people
        </Link>
      </p>
      <PageHeading title={person.fullName} />
      {saved && <Notice tone="ok">Saved. The website follows these switches now.</Notice>}
      <PersonForm key={saved ? "saved" : "edit"} person={person} action={savePerson} />
    </div>
  );
}
