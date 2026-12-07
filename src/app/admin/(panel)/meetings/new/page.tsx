import type { Metadata } from "next";
import Link from "next/link";
import { MeetingForm } from "@/components/admin/MeetingForm";
import { PageHeading, linkClass } from "@/components/admin/ui";
import { saveMeeting } from "../../../_actions/meetings";
import { adminPageData } from "../../../_lib";

export const metadata: Metadata = { title: "Add a meeting" };

export default async function NewMeetingPage() {
  const admin = await adminPageData();
  if (!admin) return null;
  const [meetings, people] = await Promise.all([admin.data.listMeetings(), admin.data.listPeople()]);
  const nextNumber = meetings.reduce((max, m) => Math.max(max, m.number), 0) + 1;
  return (
    <div className="space-y-6">
      <p>
        <Link href="/admin/meetings" className={linkClass}>
          Back to meetings
        </Link>
      </p>
      <PageHeading title="Add a meeting" intro="Fill in the date and time in India time. The number is filled in for you; change it if needed." />
      <MeetingForm
        action={saveMeeting}
        people={people.map((p) => ({ id: p.id, fullName: p.fullName, isPublic: p.consentProfile }))}
        values={{
          id: null,
          number: nextNumber,
          title: "",
          theme: "",
          date: "",
          startTime: "16:00",
          endTime: "18:00",
          kind: "regular",
          status: "draft",
          venueOverride: "",
          recap: "",
          agenda: [],
          guests: [],
        }}
      />
    </div>
  );
}
