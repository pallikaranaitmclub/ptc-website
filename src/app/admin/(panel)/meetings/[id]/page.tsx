import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { MeetingForm } from "@/components/admin/MeetingForm";
import { Notice, PageHeading, linkClass } from "@/components/admin/ui";
import { utcToIndia } from "@/lib/admin/times";
import { isUuid } from "@/lib/admin/validate";
import { saveMeeting } from "../../../_actions/meetings";
import { adminPageData, one } from "../../../_lib";

export const metadata: Metadata = { title: "Edit meeting" };

export default async function EditMeetingPage({ params, searchParams }: PageProps<"/admin/meetings/[id]">) {
  const admin = await adminPageData();
  if (!admin) return null;
  const { id } = await params;
  if (!isUuid(id)) notFound();
  const [meeting, guests, people] = await Promise.all([admin.data.getMeeting(id), admin.data.listMeetingGuests(id), admin.data.listPeople()]);
  if (!meeting) notFound();
  const saved = one((await searchParams).saved);
  const start = utcToIndia(meeting.startsAt);
  const end = meeting.endsAt ? utcToIndia(meeting.endsAt) : null;

  return (
    <div className="space-y-6">
      <p>
        <Link href="/admin/meetings" className={linkClass}>
          Back to meetings
        </Link>
      </p>
      <PageHeading
        title={`Meeting #${meeting.number}`}
        intro={meeting.status === "published" ? "Published: this meeting is on the website." : "Draft: only admins can see this meeting."}
      />
      {saved === "published" && (
        <Notice tone="ok">
          Saved and published. It is on the website now.{" "}
          <Link href={meeting.kind === "milestone" ? "/100" : "/"} className={linkClass}>
            See it on the website
          </Link>
        </Notice>
      )}
      {saved === "draft" && <Notice tone="ok">Saved as a draft. It is not on the website.</Notice>}
      <MeetingForm
        key={`${meeting.id}-${saved ?? ""}`}
        action={saveMeeting}
        people={people.map((p) => ({ id: p.id, fullName: p.fullName, isPublic: p.consentProfile }))}
        values={{
          id: meeting.id,
          number: meeting.number,
          title: meeting.title,
          theme: meeting.theme ?? "",
          date: start.date,
          startTime: start.time,
          endTime: end?.time ?? "",
          kind: meeting.kind,
          status: meeting.status,
          venueOverride: meeting.venueOverride ?? "",
          recap: meeting.recap ?? "",
          agenda: meeting.agenda,
          guests,
        }}
      />
    </div>
  );
}
