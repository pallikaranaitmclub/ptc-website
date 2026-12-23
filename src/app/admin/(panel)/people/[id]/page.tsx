import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { PersonForm } from "@/components/admin/PersonForm";
import { SpecialDaysForm } from "@/components/members/SpecialDaysForm";
import { HistoryView } from "@/components/members/HistoryView";
import { Notice, PageHeading, linkClass } from "@/components/admin/ui";
import { personPhotoNote } from "@/lib/admin/media-forms";
import { isUuid } from "@/lib/admin/validate";
import { MEDIA_LIMITS } from "@/lib/media/files";
import { splitPath } from "@/lib/media/paths";
import { daySession } from "@/lib/meeting-day/runtime";
import { NO_SPECIAL_DAYS } from "@/lib/special-days/dates";
import { savePersonSpecialDays } from "../../../_actions/special-days";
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
  // Left out if it cannot be read, so blank fields never overwrite dates on file.
  const specialDays = await admin.data.listSpecialDays().catch(() => null);
  // Their club record through the admin's own session (admin_member_history); left out if it cannot be read.
  const day = await daySession();
  const history = day.state === "signed_in" ? await day.doors.memberHistory(person.id).catch(() => null) : null;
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
      {specialDays && person.kind === "member" && (
        <div id="special-days">
          <SpecialDaysForm days={specialDays.find((d) => d.personId === person.id)?.days ?? NO_SPECIAL_DAYS} action={savePersonSpecialDays} personId={person.id} />
        </div>
      )}
      {history && <HistoryView history={history} title="Club history" id="person-history" empty="No roles, awards or check-ins on the website yet." />}
    </div>
  );
}
