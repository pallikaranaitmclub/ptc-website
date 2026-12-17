import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Notice, cardClass, linkClass } from "@/components/admin/ui";
import { ProfileForm } from "@/components/members/ProfileForm";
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
import { saveProfileAction, saveReminderEmailsAction, signOutMemberAction } from "./actions";

export const metadata: Metadata = { title: "My profile" };

function SignOut() {
  return (
    <form action={signOutMemberAction} className="mt-10">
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

/** My profile: the signed-in member's own row only (the proxy also sends signed-out visitors to the login page). */
export default async function MyProfilePage() {
  const ctx = await getMemberContext();
  if (ctx.state === "signed_out" || ctx.state === "not_configured") redirect("/members/login");
  return (
    <>
      <h1 className="text-h1 font-bold text-loyal-blue md:text-h1-lg">My profile</h1>
      {ctx.state === "member" ? (
        <>
          <p className="mt-4 text-ink-soft">Choose what the club website shows about you. Saved changes are on the website at once.</p>
          <MyUpcomingRoles data={ctx.data} />
          <InviteAGuest data={ctx.data} />
          <div className="mt-8">
            <ProfileForm profile={ctx.profile} action={saveProfileAction} />
          </div>
          <MyReminderEmails data={ctx.data} hasEmail={Boolean(ctx.profile.email)} />
        </>
      ) : (
        <div className="mt-8">
          <Notice tone={ctx.state === "not_linked" ? "info" : "error"}>
            {ctx.state === "not_linked" ? MEMBER_MESSAGES.notLinked : MEMBER_MESSAGES.unavailable}
          </Notice>
        </div>
      )}
      <SignOut />
    </>
  );
}
