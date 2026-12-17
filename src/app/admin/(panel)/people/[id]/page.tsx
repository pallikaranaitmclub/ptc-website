import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { PersonForm } from "@/components/admin/PersonForm";
import { Notice, PageHeading, linkClass } from "@/components/admin/ui";
import { personPhotoNote } from "@/lib/admin/media-forms";
import { isUuid } from "@/lib/admin/validate";
import { MEDIA_LIMITS } from "@/lib/media/files";
import { splitPath } from "@/lib/media/paths";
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
  // An admin preview of the photo, whichever bucket it is in: a short-lived signed link, never a public URL.
  const file = splitPath(person.photoPath);
  const photoUrl = file ? await admin.data.signedFileUrl(file.bucket, file.name, MEDIA_LIMITS.previewSeconds).catch(() => null) : null;
  const photoNote = personPhotoNote(person);
  return (
    <div className="space-y-6">
      <p>
        <Link href="/admin/people" className={linkClass}>
          Back to people
        </Link>
      </p>
      <PageHeading title={person.fullName} />
      {saved && <Notice tone="ok">{photoNote ? `Saved. ${photoNote}` : "Saved. The website follows these switches now."}</Notice>}
      {/* A new photo path (after Add, Replace, Remove or a move) starts the form afresh, so a chosen file is never sent twice. */}
      <PersonForm key={`${saved ? "saved" : "edit"} ${person.photoPath ?? ""}`} person={person} action={savePerson} photoUrl={photoUrl} />
    </div>
  );
}
