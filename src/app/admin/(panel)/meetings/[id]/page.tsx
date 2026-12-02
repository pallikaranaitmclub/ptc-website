import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { AwardForm } from "@/components/admin/ClubForms";
import { MeetingForm } from "@/components/admin/MeetingForm";
import { Notice, PageHeading, cardClass, linkClass } from "@/components/admin/ui";
import { utcToIndia } from "@/lib/admin/times";
import { isUuid } from "@/lib/admin/validate";
import { saveAward } from "../../../_actions/club";
import { saveMeeting } from "../../../_actions/meetings";
import { adminPageData, one } from "../../../_lib";

export const metadata: Metadata = { title: "Edit meeting" };

export default async function EditMeetingPage({ params, searchParams }: PageProps<"/admin/meetings/[id]">) {
  const admin = await adminPageData();
  if (!admin) return null;
  const { id } = await params;
  if (!isUuid(id)) notFound();
  const [meeting, guests, people, allAwards] = await Promise.all([
    admin.data.getMeeting(id),
    admin.data.listMeetingGuests(id),
    admin.data.listPeople(),
    admin.data.listAwards(),
  ]);
  if (!meeting) notFound();
  const query = await searchParams;
  const saved = one(query.saved);
  const awardSaved = one(query.award) === "saved";
  const awards = allAwards.filter((a) => a.meetingId === meeting.id);
  const personOptions = people.map((p) => ({ id: p.id, fullName: p.fullName, isPublic: p.consentProfile }));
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
        people={personOptions}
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

      <section id="awards" aria-labelledby="awards-title" className="space-y-4 border-t border-cool-gray pt-8">
        <h2 id="awards-title" className="text-h2 font-semibold text-loyal-blue">
          Awards at this meeting
        </h2>
        <p className="text-small text-ink-soft">
          Awards that are on the website show on the Wall of Fame, and on this meeting&rsquo;s page once the meeting is published. They take the meeting&rsquo;s date.
        </p>
        {awardSaved && (
          <Notice tone="ok">
            Award saved.{" "}
            <Link href="/wall-of-fame" className={linkClass}>
              See the Wall of Fame
            </Link>
          </Notice>
        )}
        {awards.length === 0 ? (
          <p>No awards added yet.</p>
        ) : (
          <ul className="space-y-3" aria-label="Awards at this meeting">
            {awards.map((a) => (
              <li key={a.id} className={`${cardClass} flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between`} data-testid="meeting-award-row">
                <Link href={`/admin/awards/${a.id}`} className={`${linkClass} font-heading`}>
                  {a.title}: {a.personName ?? "Unknown person"}
                </Link>
                <p className={`text-small font-semibold ${a.published ? "text-loyal-blue" : "text-true-maroon"}`}>{a.published ? "On the website" : "Draft"}</p>
              </li>
            ))}
          </ul>
        )}
        <h3 className="text-h3 font-semibold text-loyal-blue">Add an award</h3>
        <AwardForm key={`award-${awards.length}`} award={null} people={personOptions} action={saveAward} meeting={{ number: meeting.number }} />
      </section>
    </div>
  );
}
