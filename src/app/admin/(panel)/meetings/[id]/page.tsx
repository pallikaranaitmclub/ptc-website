import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { AgendaEditor, CopyText } from "@/components/admin/AgendaEditor";
import { AddLeaderForm, AwardForm } from "@/components/admin/ClubForms";
import { PhotoUploader } from "@/components/admin/GalleryForms";
import { MeetingForm } from "@/components/admin/MeetingForm";
import { PhotoList } from "@/components/admin/PhotoList";
import { RoleSlotsPanel } from "@/components/admin/RoleSlots";
import { T360RolesPanel } from "@/components/admin/T360";
import { Notice, PageHeading, cardClass, linkClass } from "@/components/admin/ui";
import { AttendancePanel } from "@/components/meeting-day/AttendancePanel";
import { RecapTextPanel } from "@/components/meeting-day/RecapTextPanel";
import type { MeetingRecap } from "@/lib/recap/types";
import { daySession } from "@/lib/meeting-day/runtime";
import type { Attendance } from "@/lib/meeting-day/types";
import { markPresentAction, unmarkPresentAction } from "@/app/members/meeting/actions";
import { adminAgendaSlots } from "@/lib/admin/agenda";
import { matchT360 } from "@/lib/admin/role-board";
import { adminSlotGroups } from "@/lib/admin/role-slots";
import { utcToIndia } from "@/lib/admin/times";
import { serverNow } from "@/lib/test-clock";
import { isUuid } from "@/lib/admin/validate";
import { agendaShareText, buildAgenda } from "@/lib/roles/agenda";
import { siteUrl } from "@/lib/site";
import { saveAward } from "../../../_actions/club";
import { agendaAction } from "../../../_actions/agenda";
import { addLeader, saveMeeting } from "../../../_actions/meetings";
import { roleSlotAction } from "../../../_actions/role-slots";
import { adminPageData, one, photoPreviews, readT360, readT360Roles } from "../../../_lib";

export const metadata: Metadata = { title: "Edit meeting" };

export default async function EditMeetingPage({ params, searchParams }: PageProps<"/admin/meetings/[id]">) {
  const admin = await adminPageData();
  if (!admin) return null;
  const { id } = await params;
  if (!isUuid(id)) notFound();
  const [meeting, guests, people, allAwards, photos, t360, siteRoles] = await Promise.all([
    admin.data.getMeeting(id),
    admin.data.listMeetingGuests(id),
    admin.data.listPeople(),
    admin.data.listAwards(),
    admin.data.listPhotos(id),
    readT360(admin.data),
    admin.data.roleSlots(id).catch(() => null),
  ]);
  const agendaPlan = siteRoles?.roleBooking === "site" ? await admin.data.getAgendaPlan(id).catch(() => undefined) : undefined;
  if (!meeting) notFound();
  // Roles from T360: the T360 meeting on this meeting's India date (AC8)
  const t360Match = t360.meetings ? matchT360(meeting.startsAt, t360.meetings) : null;
  const t360Roles = t360Match?.kind === "one" ? await readT360Roles(admin.data, [t360Match.meeting.t360MeetingId]) : [];
  const previews = await photoPreviews(admin.data, photos);
  const shown = photos.filter((p) => p.published && p.storagePath.startsWith("public-media/")).length;
  const query = await searchParams;
  const saved = one(query.saved);
  const awardSaved = one(query.award) === "saved";
  const leaderId = one(query.leader);
  const addedLeader = leaderId && isUuid(leaderId) ? people.find((p) => p.id === leaderId) : undefined;
  const awards = allAwards.filter((a) => a.meetingId === meeting.id);
  const personOptions = people.map((p) => ({ id: p.id, fullName: p.fullName, isPublic: p.consentProfile }));
  // The agenda's copy texts, built here from admin data: WhatsApp with full names (the member group), LinkedIn with public names only.
  const agendaTexts =
    siteRoles && agendaPlan !== undefined
      ? (["whatsapp", "linkedin"] as const).map((format) => {
          const slots = adminAgendaSlots(siteRoles.slots, people, format === "whatsapp" ? "full" : "public");
          const agenda = buildAgenda({ startsAt: meeting.startsAt, theme: meeting.theme, slots, plan: agendaPlan });
          return agendaShareText({ meetingNumber: meeting.number, startsAt: meeting.startsAt, theme: meeting.theme, agenda, pageUrl: `${siteUrl()}/meetings/${meeting.number}/agenda`, format });
        })
      : null;
  // Attendance through the admin's own meeting-day doors (marks and unmarks are in the audit log).
  let attendance: Attendance | null = null;
  let recap: MeetingRecap | null = null;
  if (meeting.status === "published") {
    const day = await daySession();
    if (day.state === "signed_in") {
      [attendance, recap] = await Promise.all([day.doors.attendance(meeting.number).catch(() => null), day.doors.meetingRecap(meeting.number).catch(() => null)]);
    }
  }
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
      {meeting.status === "published" && Date.parse(meeting.endsAt ?? meeting.startsAt) > serverNow().getTime() && (
        <p>
          <Link href={`/admin/meetings/${meeting.id}/flyer`} className={`${linkClass} inline-flex min-h-11 items-center`} data-testid="meeting-flyer">
            Flyer for this meeting
          </Link>
          <span className="block text-small text-ink-soft">The picture and the caption, ready to share on WhatsApp.</span>
        </p>
      )}
      {meeting.status === "published" && Date.parse(meeting.endsAt ?? meeting.startsAt) <= serverNow().getTime() && (
        <p>
          <Link href={`/admin/meetings/${meeting.id}/winners`} className={`${linkClass} inline-flex min-h-11 items-center`} data-testid="meeting-winners">
            Winners flyer for this meeting
          </Link>
          <span className="block text-small text-ink-soft">The winners&rsquo; picture and the caption, ready to share on WhatsApp.</span>
        </p>
      )}
      {meeting.status === "published" && (
        <p>
          <Link href={`/members/host/${meeting.number}`} className={`${linkClass} inline-flex min-h-11 items-center`} data-testid="run-voting">
            Run voting and feedback for this meeting
          </Link>
          <span className="block text-small text-ink-soft">The room QR code, the names on the ballot, open and close voting, live results and winners.</span>
        </p>
      )}
      {meeting.status === "published" &&
        (attendance ? (
          <AttendancePanel
            attendance={attendance}
            mode="admin"
            markPresent={markPresentAction.bind(null, meeting.number)}
            unmarkPresent={unmarkPresentAction.bind(null, meeting.number)}
          />
        ) : (
          <Notice tone="info">The attendance could not be read right now. Please reload the page.</Notice>
        ))}
      {recap && <RecapTextPanel recap={recap} pageUrl={`${siteUrl()}/meetings/${meeting.number}`} />}
      <MeetingForm
        key={`${meeting.id}-${saved ?? ""}-${addedLeader?.id ?? ""}`}
        action={saveMeeting}
        people={personOptions}
        guestsNotice={
          addedLeader && (
            <Notice tone="ok">
              {addedLeader.fullName} is added as a chief guest. Write their message below and tap Save changes. Nothing about them shows on the
              website until you turn on &quot;Show this person on the website&quot; for them in People, where you can also add their photo.{" "}
              <Link href={`/admin/people/${addedLeader.id}`} className={linkClass}>
                Open {addedLeader.fullName} in People
              </Link>
            </Notice>
          )
        }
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

      {siteRoles ? (
        <RoleSlotsPanel
          meetingId={meeting.id}
          meetingNumber={meeting.number}
          published={meeting.status === "published"}
          roleBooking={siteRoles.roleBooking}
          groups={adminSlotGroups(siteRoles.slots)}
          people={people.map((p) => ({ id: p.id, fullName: p.fullName }))}
          action={roleSlotAction}
        />
      ) : (
        <Notice tone="info">The roles booked on the website could not be read right now. Please reload the page.</Notice>
      )}

      {siteRoles?.roleBooking === "site" &&
        (agendaPlan === undefined || !agendaTexts ? (
          <Notice tone="info">The agenda could not be read right now. Please reload the page.</Notice>
        ) : (
          <>
            <AgendaEditor
              meetingId={meeting.id}
              meetingNumber={meeting.number}
              published={meeting.status === "published"}
              startsAt={meeting.startsAt}
              theme={meeting.theme}
              slots={adminAgendaSlots(siteRoles.slots, people, "full")}
              plan={agendaPlan}
              action={agendaAction}
            />
            <div className="grid gap-6 md:grid-cols-2" aria-label="Agenda texts to paste">
              <CopyText id="copy-whatsapp" label="Copy for WhatsApp" hint="For the members' WhatsApp group: full names of everyone booked, guests too. From the saved agenda." text={agendaTexts[0]} />
              <CopyText id="copy-linkedin" label="Copy for LinkedIn" hint={'For a public post: a name only when "Show this person on the website" is on; guests show as Guest.'} text={agendaTexts[1]} />
            </div>
          </>
        ))}

      <T360RolesPanel match={t360Roles === null ? null : t360Match} roles={t360Roles ?? []} summary={t360.summary} now={serverNow()} />

      <section id="add-leader" aria-labelledby="add-leader-title" className="space-y-4 border-t border-cool-gray pt-8">
        <h2 id="add-leader-title" className="text-h2 font-semibold text-loyal-blue">
          Add a new leader
        </h2>
        <p className="text-small text-ink-soft">
          Not in the People list yet? Add a District or club leader here without leaving this page. They are added to People as a guest of
          honour with every switch off, and listed as a chief guest above. Save any changes above first: adding a leader reloads this page.
          Add their photo on the People page.
        </p>
        <AddLeaderForm key={`leader-${addedLeader?.id ?? ""}`} meetingId={meeting.id} action={addLeader} />
      </section>

      <section id="awards" aria-labelledby="awards-title" className="space-y-4 border-t border-cool-gray pt-8">
        <h2 id="awards-title" className="text-h2 font-semibold text-loyal-blue">
          Awards at this meeting
        </h2>
        <p className="text-small text-ink-soft">
          Awards that are on the website show on the Wall of Fame, and on this meeting&rsquo;s page once the meeting is published. They take the meeting&rsquo;s date.
          Winners saved after the vote go on the Wall of Fame by themselves once the meeting is over; no need to add them here.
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

      <section id="photos" aria-labelledby="meeting-photos-title" className="space-y-4 border-t border-cool-gray pt-8">
        <h2 id="meeting-photos-title" className="text-h2 font-semibold text-loyal-blue">
          Photos
        </h2>
        <p className="text-small text-ink-soft">
          The poster shows beside the meeting details and on the meeting cards, group photos lead the recap, winner photos show in a Winners
          strip with their captions, then the moments. A photo shows on the website only after you describe it, tick the consent box and
          publish it. {photos.length} {photos.length === 1 ? "photo" : "photos"}, {shown} on the website.
        </p>
        <PhotoUploader key={`uploader-${meeting.id}`} meeting={{ id: meeting.id, number: meeting.number }} mode="buttons" />
        {photos.length === 0 ? (
          <p>No photos for this meeting yet. Use the buttons above.</p>
        ) : (
          <PhotoList photos={photos} previews={previews} />
        )}
        {shown > 0 && meeting.status === "published" && (
          <p>
            <Link href={`/meetings/${meeting.number}`} className={linkClass}>
              See this meeting on the website
            </Link>
          </p>
        )}
      </section>
    </div>
  );
}
