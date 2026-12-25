import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Notice, cardClass, linkClass } from "@/components/admin/ui";
import { HistoryView } from "@/components/members/HistoryView";
import { ProfileForm } from "@/components/members/ProfileForm";
import { SpecialDaysForm } from "@/components/members/SpecialDaysForm";
import { InviteCopyButton } from "@/components/members/InviteCopyButton";
import { ReminderEmailsForm } from "@/components/members/ReminderEmailsForm";
import { buttonClasses } from "@/components/ui/Button";
import { getMemberContext } from "@/lib/members/auth";
import { formatInIndia } from "@/lib/datetime";
import { getMeetings, getSiteSettings } from "@/lib/content/index";
import { inviteUrl, inviteWhatsappText } from "@/lib/guests/invite";
import { qrSvg } from "@/lib/guests/qr";
import { siteUrl } from "@/lib/site";
import { serverNow } from "@/lib/test-clock";
import { readWeeklyConfig } from "@/lib/weekly/config";
import { MEMBER_MESSAGES } from "@/lib/members/messages";
import type { MemberData } from "@/lib/members/types";
import { roomSession } from "@/lib/feedback/runtime";
import type { MyFeedbackSlip, RoomSessionDoors } from "@/lib/feedback/types";
import { daySession } from "@/lib/meeting-day/runtime";
import { fillerBreakdown, formatMmSs } from "@/lib/meeting-day/logic";
import { RESULT_LABELS, TIMER_KIND_LABELS, type DaySessionDoors, type MeetingTool } from "@/lib/meeting-day/types";
import { saveProfileAction, saveReminderEmailsAction, saveSpecialDaysAction, signOutMemberAction } from "./actions";

export const metadata: Metadata = { title: "My profile" };

function SignOut() {
  return (
    <form action={signOutMemberAction} className="mt-4">
      <button type="submit" className={buttonClasses("secondary", "w-full sm:w-auto")}>
        Sign out
      </button>
    </form>
  );
}

/** The member's own roles in meetings booked on the website, soonest first (member_my_roles). */
async function MyUpcomingRoles({ data }: { data: MemberData }) {
  const roles = await data.myRoles().catch(() => null);
  return (
    <section aria-labelledby="my-roles" className={`${cardClass} mt-8 space-y-3`} data-testid="my-roles">
      <h2 id="my-roles" className="text-h3 font-semibold text-loyal-blue">
        My upcoming roles
      </h2>
      {roles === null ? (
        <p>{MEMBER_MESSAGES.unavailable}</p>
      ) : roles.length === 0 ? (
        <p className="text-ink-soft">No roles booked on the website yet. Open a meeting page to book one.</p>
      ) : (
        <ul className="divide-y divide-cool-gray">
          {roles.map((r) => (
            <li key={r.slotId} className="py-3">
              <Link href={`/meetings/${r.meetingNumber}`} className={`${linkClass} inline-flex min-h-11 items-center`}>
                Meeting #{r.meetingNumber}, {formatInIndia(r.startsAt, "shortDate")}
              </Link>
              <p>
                {r.roleName}
                {r.details.speechTitle && <span className="text-ink-soft">: {r.details.speechTitle}</span>}
              </p>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/**
 * "Invite a guest" (spec "Guest invites and follow-up", pick 2): the member's
 * own link for the next published meeting, its QR code (made on the server)
 * and a ready text for WhatsApp. Hidden if the code cannot be read.
 */
async function InviteAGuest({ data }: { data: MemberData }) {
  const code = await data.myInviteCode().catch(() => null);
  if (!code) return null;
  const now = serverNow().getTime();
  const [meetings, settings] = await Promise.all([getMeetings(), getSiteSettings()]);
  const next = meetings.filter((m) => Date.parse(m.startsAt) > now).sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt))[0] ?? null;
  const url = inviteUrl(readWeeklyConfig(process.env).siteUrl ?? siteUrl(), code, next?.number ?? null);
  const text = inviteWhatsappText({
    clubName: settings.club.name,
    meeting: next ? { number: next.number, startsAt: next.startsAt } : null,
    url,
    startTime: settings.schedule.startTime,
    endTime: settings.schedule.endTime,
    venueName: settings.venue.name,
  });
  const svg = await qrSvg(url, "QR code for your invite link");
  return (
    <section aria-labelledby="invite-guest" className={`${cardClass} mt-8 space-y-4`} data-testid="invite-guest">
      <h2 id="invite-guest" className="text-h3 font-semibold text-loyal-blue">
        Invite a guest
      </h2>
      <p>
        Share your own link{next ? ` for Meeting #${next.number}, ${formatInIndia(next.startsAt, "shortDate")}` : ""}. When a guest registers with it, the club team
        sees that you invited them.
      </p>
      <p className="font-semibold break-all" data-testid="invite-link">
        {url}
      </p>
      <div className="w-full max-w-56 border border-cool-gray bg-white p-2" data-testid="invite-qr" dangerouslySetInnerHTML={{ __html: svg }} />
      <p className="text-small text-ink-soft">A guest can scan this QR code with their phone camera.</p>
      <p className="rounded-card bg-fair-gray p-3 text-small whitespace-pre-line" data-testid="invite-text">
        {text}
      </p>
      <InviteCopyButton text={text} />
    </section>
  );
}

/** The member's own reminder-emails switch (member_weekly_emails); hidden if it cannot be read. */
async function MyReminderEmails({ data, hasEmail }: { data: MemberData; hasEmail: boolean }) {
  const on = await data.myWeeklyEmails().catch(() => null);
  if (on === null) return null;
  return (
    <div className="mt-8">
      <ReminderEmailsForm on={on} hasEmail={hasEmail} action={saveReminderEmailsAction} />
    </div>
  );
}

/** The member's own birthday and anniversary (member_special_days); hidden if they cannot be read. */
async function MySpecialDays({ data }: { data: MemberData }) {
  const days = await data.mySpecialDays().catch(() => null);
  if (!days) return null;
  return (
    <div className="mt-8">
      <SpecialDaysForm days={days} action={saveSpecialDaysAction} />
    </div>
  );
}

/** "You are TMOD of #106: run voting": the rooms this member hosts, from 7 days ago to 7 days ahead (member_my_rooms). Hidden when none. */
async function MyRooms({ doors }: { doors: RoomSessionDoors }) {
  const rooms = await doors.memberMyRooms().catch(() => []);
  if (rooms.length === 0) return null;
  return (
    <section aria-labelledby="my-rooms" className={`${cardClass} mt-8 space-y-3`} data-testid="my-rooms">
      <h2 id="my-rooms" className="text-h3 font-semibold text-loyal-blue">
        Voting and feedback
      </h2>
      <ul className="space-y-2">
        {rooms.map((r) => (
          <li key={r.meetingId}>
            <Link href={`/members/host/${r.meetingNumber}`} className={`${linkClass} inline-flex min-h-11 items-center`}>
              You are TMOD of #{r.meetingNumber} ({formatInIndia(r.startsAt, "shortDate")}): run voting
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** "Feedback on your speeches": slips written to this member as a speaker, by meeting, newest first (member_my_feedback_slips). */
async function MyFeedback({ doors }: { doors: RoomSessionDoors }) {
  const slips = await doors.memberMyFeedbackSlips().catch(() => null);
  const meetings = new Map<number, { title: string; startsAt: string; slips: MyFeedbackSlip[] }>();
  for (const s of slips ?? []) {
    const m = meetings.get(s.meetingNumber) ?? { title: s.meetingTitle, startsAt: s.meetingStartsAt, slips: [] };
    m.slips.push(s);
    meetings.set(s.meetingNumber, m);
  }
  return (
    <section aria-labelledby="my-feedback" className={`${cardClass} mt-8 space-y-4`} data-testid="my-feedback">
      <h2 id="my-feedback" className="text-h3 font-semibold text-loyal-blue">
        Feedback on your speeches
      </h2>
      {slips === null ? (
        <p>{MEMBER_MESSAGES.unavailable}</p>
      ) : slips.length === 0 ? (
        <p className="text-ink-soft">No feedback slips yet. After you give a prepared speech, the slips people write to you show here.</p>
      ) : (
        [...meetings.entries()].map(([number, m]) => (
          <div key={number} className="space-y-3 border-t border-cool-gray pt-3">
            <h3 className="font-heading font-semibold text-ink">
              Meeting #{number}, {formatInIndia(m.startsAt, "shortDate")}
            </h3>
            <ul className="space-y-3">
              {m.slips.map((s) => (
                <li key={s.slipId} className="space-y-1 rounded-card bg-fair-gray p-3" data-testid="feedback-slip">
                  {s.wentWell && (
                    <p className="whitespace-pre-line">
                      <span className="font-semibold">What worked well: </span>
                      {s.wentWell}
                    </p>
                  )}
                  {s.tryNext && (
                    <p className="whitespace-pre-line">
                      <span className="font-semibold">One thing to try next time: </span>
                      {s.tryNext}
                    </p>
                  )}
                  <p className="text-small text-ink-soft">From {s.writerName ?? "Anonymous"}</p>
                </li>
              ))}
            </ul>
          </div>
        ))
      )}
    </section>
  );
}

/** The rooms and slips need the login's own doors; hidden if the session cannot be read. */
async function MyMeetingFeedback() {
  const session = await roomSession();
  if (session.state !== "signed_in") return null;
  return (
    <>
      <MyRooms doors={session.doors} />
      <MyFeedback doors={session.doors} />
    </>
  );
}

const TOOL_LINKS: Record<MeetingTool, { path: string; role: string; screen: string }> = {
  timer: { path: "timer", role: "Timer", screen: "Timer's" },
  ah_counter: { path: "ah-counter", role: "Ah-Counter", screen: "Ah-Counter's" },
  grammarian: { path: "grammarian", role: "Grammarian", screen: "Grammarian's" },
};

/** "You are Timer of #106": links to the Timer's, Ah-Counter's and Grammarian's screens for this week's meetings (member_my_meeting_tools). Hidden when none. */
async function MyTools({ doors }: { doors: DaySessionDoors }) {
  const tools = await doors.myTools().catch(() => []);
  if (tools.length === 0) return null;
  return (
    <section aria-labelledby="my-tools" className={`${cardClass} mt-8 space-y-3`} data-testid="my-tools">
      <h2 id="my-tools" className="text-h3 font-semibold text-loyal-blue">
        Your meeting-day screens
      </h2>
      <ul className="space-y-2">
        {tools.map((t) => (
          <li key={`${t.meetingNumber}-${t.tool}`}>
            <Link href={`/members/meeting/${t.meetingNumber}/${TOOL_LINKS[t.tool].path}`} className={`${linkClass} inline-flex min-h-11 items-center`}>
              You are {TOOL_LINKS[t.tool].role} of #{t.meetingNumber} ({formatInIndia(t.startsAt, "shortDate")}): open the {TOOL_LINKS[t.tool].screen} screen
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** "Your meeting stats": this member's own times and filler counts, newest meeting first (member_my_meeting_stats). */
async function MyStats({ doors }: { doors: DaySessionDoors }) {
  const stats = await doors.myStats().catch(() => null);
  return (
    <section aria-labelledby="my-stats" className={`${cardClass} mt-8 space-y-4`} data-testid="my-stats">
      <h2 id="my-stats" className="text-h3 font-semibold text-loyal-blue">
        Your meeting stats
      </h2>
      {stats === null ? (
        <p>{MEMBER_MESSAGES.unavailable}</p>
      ) : stats.length === 0 ? (
        <p className="text-ink-soft">No times or filler counts yet. After the Timer or the Ah-Counter records you at a meeting, they show here.</p>
      ) : (
        <ul className="space-y-3">
          {stats.map((m) => (
            <li key={m.meetingNumber} className="space-y-1 border-t border-cool-gray pt-3">
              <h3 className="font-heading font-semibold text-ink">
                Meeting #{m.meetingNumber}, {formatInIndia(m.startsAt, "shortDate")}
              </h3>
              {m.timings.map((t, i) => (
                <p key={i}>
                  {TIMER_KIND_LABELS[t.kind]}: {formatMmSs(t.durationSeconds)}, {RESULT_LABELS[t.result]}{" "}
                  <span className="text-small text-ink-soft">
                    (green {formatMmSs(t.greenSeconds)}, red {formatMmSs(t.redSeconds)})
                  </span>
                </p>
              ))}
              {m.fillers && (
                <p>
                  Filler words: {m.fillers.total}
                  {m.fillers.total > 0 ? ` (${fillerBreakdown(m.fillers)})` : ""}
                </p>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** "My history": this member's own roles, speeches, awards and meetings attended (member_my_history). Only the member and admins see it. */
async function MyHistory({ doors }: { doors: DaySessionDoors }) {
  const history = await doors.myHistory().catch(() => undefined);
  if (history === undefined) {
    return (
      <section aria-labelledby="my-history" className={`${cardClass} mt-8`} data-testid="history">
        <h2 id="my-history" className="text-h3 font-semibold text-loyal-blue">
          My history
        </h2>
        <p className="mt-3">{MEMBER_MESSAGES.unavailable}</p>
      </section>
    );
  }
  return <HistoryView history={history} title="My history" id="my-history" empty="Nothing yet. Your roles, speeches, awards and meetings attended show here after each meeting." />;
}

/** "Grammarian's notes": what the Grammarian noted about this member, newest meeting first (member_my_grammar_notes). Hidden when none. */
async function MyGrammarNotes({ doors }: { doors: DaySessionDoors }) {
  const notes = await doors.myGrammarNotes().catch(() => []);
  if (notes.length === 0) return null;
  return (
    <section aria-labelledby="my-grammar" className={`${cardClass} mt-8 space-y-4`} data-testid="my-grammar">
      <h2 id="my-grammar" className="text-h3 font-semibold text-loyal-blue">
        Grammarian&apos;s notes
      </h2>
      <ul className="space-y-3">
        {notes.map((m) => (
          <li key={m.meetingNumber} className="space-y-1 border-t border-cool-gray pt-3">
            <h3 className="font-heading font-semibold text-ink">
              Meeting #{m.meetingNumber}, {formatInIndia(m.startsAt, "shortDate")}
            </h3>
            <p>
              {m.word ? `Word of the day "${m.word}"` : "Word of the day"}: used {m.wordUses === 1 ? "1 time" : `${m.wordUses} times`}
            </p>
            {m.goodUse && <p className="whitespace-pre-line">Good use: {m.goodUse}</p>}
            {m.toImprove && <p className="whitespace-pre-line">To improve: {m.toImprove}</p>}
          </li>
        ))}
      </ul>
    </section>
  );
}

/** The meeting-day screens and stats need the login's own doors; hidden if the session cannot be read. */
async function MyMeetingDay() {
  const session = await daySession();
  if (session.state !== "signed_in") return null;
  return (
    <>
      <MyTools doors={session.doors} />
      <MyStats doors={session.doors} />
      <MyGrammarNotes doors={session.doors} />
      <MyHistory doors={session.doors} />
    </>
  );
}

/** My profile: the signed-in member's own row only (the proxy also sends signed-out visitors to the login page). */
export default async function MyProfilePage({ searchParams }: PageProps<"/members">) {
  const ctx = await getMemberContext();
  if (ctx.state === "signed_out" || ctx.state === "not_configured") redirect("/members/login");
  const passwordSaved = (await searchParams).password_saved === "1";
  return (
    <>
      <h1 className="text-h1 font-bold text-loyal-blue md:text-h1-lg">My profile</h1>
      {passwordSaved && (
        <div className="mt-6">
          <Notice tone="ok">{MEMBER_MESSAGES.passwordSaved}</Notice>
        </div>
      )}
      {ctx.state === "member" ? (
        <>
          <p className="mt-4 text-ink-soft">Choose what the club website shows about you. Saved changes are on the website at once.</p>
          <p className="mt-4">
            <Link href="/members/resources" className={`${linkClass} inline-flex min-h-11 items-center`}>
              Club resources
            </Link>
            <span className="block text-small text-ink-soft">Videos, evaluation forms and guides to help you prepare.</span>
          </p>
          <p className="mt-2">
            <Link href="/members/table-topics" className={`${linkClass} inline-flex min-h-11 items-center`}>
              Table Topics questions
            </Link>
            <span className="block text-small text-ink-soft">What was asked at past meetings, and a place to save yours.</span>
          </p>
          <MyUpcomingRoles data={ctx.data} />
          <MyMeetingFeedback />
          <MyMeetingDay />
          <InviteAGuest data={ctx.data} />
          <div className="mt-8">
            <ProfileForm profile={ctx.profile} action={saveProfileAction} />
          </div>
          <MySpecialDays data={ctx.data} />
          <MyReminderEmails data={ctx.data} hasEmail={Boolean(ctx.profile.email)} />
        </>
      ) : (
        <div className="mt-8">
          <Notice tone={ctx.state === "not_linked" ? "info" : "error"}>
            {ctx.state === "not_linked" ? MEMBER_MESSAGES.notLinked : MEMBER_MESSAGES.unavailable}
          </Notice>
        </div>
      )}
      <p className="mt-10">
        <Link href="/members/password" className={`${linkClass} inline-flex min-h-11 items-center`}>
          Set or change my password
        </Link>
      </p>
      <SignOut />
    </>
  );
}
