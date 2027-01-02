import type { Metadata } from "next";
import Link from "next/link";
import { ButtonLinkTo, Notice, PageHeading, cardClass, linkClass } from "@/components/admin/ui";
import { syncStatusNotice } from "@/lib/admin/role-board";
import { formatInIndia } from "@/lib/datetime";
import { nextMeeting } from "@/lib/admin/dashboard";
import { rangeDates } from "@/lib/admin/visitors";
import { serverNow } from "@/lib/test-clock";
import { WeeklyPanel } from "@/components/admin/WeeklyPanel";
import { loadWeeklyPanel } from "@/lib/weekly/admin-panel";
import { readWeeklyConfig } from "@/lib/weekly/config";
import { weeklyVenue } from "@/lib/weekly/runtime";
import { siteUrl } from "@/lib/site";
import { GUEST_STAGES } from "@/lib/guests/planner";
import { GUEST_STAGE_LABELS, guestsThisMonth } from "@/lib/guests/stages";
import { sendWeeklyTest } from "../_actions/weekly";
import { getAdminAccess } from "@/lib/admin/auth";
import { ADMIN_MESSAGES } from "@/lib/admin/messages";
import { adminPageData } from "../_lib";

export const metadata: Metadata = { title: "Dashboard" };

export default async function DashboardPage() {
  const admin = await adminPageData();
  if (!admin) return null;
  const { data } = admin;
  // An admin who has not set up two-step sign-in yet, while it is not required, is asked to.
  const { step } = await getAdminAccess();
  const askTwoStep = step !== null && step.listed && !step.hasVerifiedFactor && !step.required;
  const clock = serverNow();
  const week = rangeDates("7d", clock);
  const [counts, meetings, rsvps, sync, visitors, guests] = await Promise.all([
    data.counts(),
    data.listMeetings(),
    data.listRsvps(),
    data.t360SyncSummary().catch(() => null),
    // unique visitors in the last 7 days; a failure here never breaks the dashboard
    data.visitorStats(week.from, week.to).then((s) => s.uniques).catch(() => null),
    // this month's guests by stage; a failure here never breaks the dashboard
    data.listGuestRegistrations().catch(() => null),
  ]);
  // the weekly emails panel; a failure here never breaks the dashboard
  const weekly = await weeklyVenue()
    .then((venue) => loadWeeklyPanel(data, { now: clock, venue, siteUrl: readWeeklyConfig(process.env).siteUrl ?? siteUrl() }))
    .catch(() => null);
  const now = clock.getTime();
  // only a late T360 sync needs attention here; the Meetings screen always shows the last update (AC11)
  const syncNotice = sync ? syncStatusNotice(clock, sync) : null;
  const next = nextMeeting(meetings, now, (m) => m.status === "published");
  const milestone = nextMeeting(meetings, now, (m) => m.status === "published" && m.kind === "milestone");
  const attending = milestone ? rsvps.filter((r) => r.meetingId === milestone.id).reduce((sum, r) => sum + r.partySize, 0) : 0;
  const guestMonth = guests ? guestsThisMonth(guests, clock) : null;
  const rsvpCount = milestone ? rsvps.filter((r) => r.meetingId === milestone.id).length : 0;

  const tiles = [
    { href: "/admin/guestbook", count: counts.pendingWishes, label: counts.pendingWishes === 1 ? "wish waiting for approval" : "wishes waiting for approval", id: "pending-wishes" },
    { href: "/admin/guests", count: counts.newGuests, label: counts.newGuests === 1 ? "new guest registration" : "new guest registrations", id: "new-guests" },
    { href: "/admin/messages", count: counts.newMessages, label: counts.newMessages === 1 ? "new contact message" : "new contact messages", id: "new-messages" },
    ...(visitors === null ? [] : [{ href: "/admin/visitors", count: visitors, label: visitors === 1 ? "visitor this week" : "visitors this week", id: "visitors-week" }]),
  ];

  return (
    <div className="space-y-8">
      <PageHeading title="Dashboard" intro="What needs your attention today." action={<ButtonLinkTo href="/admin/meetings/new">Add a meeting</ButtonLinkTo>} />

      {askTwoStep && (
        <div data-testid="two-step-notice">
          <Notice tone="info">
            <Link href="/admin/two-step" className={`${linkClass} inline-flex min-h-11 items-center`}>
              {ADMIN_MESSAGES.setUpLink}
            </Link>
            . {ADMIN_MESSAGES.setUpNotice}
          </Notice>
        </div>
      )}

      {syncNotice?.tone === "error" && (
        <div data-testid="t360-sync-late">
          <Notice tone="error">
            {syncNotice.text}{" "}
            <Link href="/admin/meetings" className={linkClass}>
              See the meetings
            </Link>
          </Notice>
        </div>
      )}

      <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4" aria-label="To do">
        {tiles.map((t) => (
          <li key={t.id}>
            <Link href={t.href} className={`${cardClass} flex min-h-24 items-center gap-4 hover:border-loyal-blue`} data-testid={t.id}>
              <span className="font-heading text-h1 font-bold text-loyal-blue tabular-nums">{t.count}</span>
              <span className="font-semibold text-ink">{t.label}</span>
            </Link>
          </li>
        ))}
      </ul>

      <div className="grid gap-4 md:grid-cols-2">
        <section aria-labelledby="next-meeting" className={cardClass}>
          <h2 id="next-meeting" className="text-h3 font-semibold text-loyal-blue">
            Next meeting
          </h2>
          {next ? (
            <p className="mt-2">
              <Link href={`/admin/meetings/${next.id}`} className={linkClass}>
                Meeting #{next.number}
                {next.title !== `Meeting #${next.number}` && `: ${next.title}`}
              </Link>
              <br />
              {formatInIndia(new Date(next.startsAt).toISOString(), "date")}, {formatInIndia(new Date(next.startsAt).toISOString(), "time")}
            </p>
          ) : (
            <p className="mt-2">
              No meeting is published yet.{" "}
              <Link href="/admin/meetings/new" className={linkClass}>
                Add a meeting
              </Link>
            </p>
          )}
        </section>
        <section aria-labelledby="milestone-rsvps" className={cardClass}>
          <h2 id="milestone-rsvps" className="text-h3 font-semibold text-loyal-blue">
            RSVPs for the 100th Milestone Meeting
          </h2>
          {milestone ? (
            <p className="mt-2" data-testid="milestone-rsvps">
              <span className="font-heading text-h2 font-bold text-loyal-blue tabular-nums">{attending}</span> people coming, from {rsvpCount}{" "}
              {rsvpCount === 1 ? "RSVP" : "RSVPs"} (Meeting #{milestone.number}).{" "}
              <Link href="/admin/guests#rsvps" className={linkClass}>
                See the list
              </Link>
            </p>
          ) : (
            <p className="mt-2">No milestone meeting is published.</p>
          )}
        </section>
      </div>

      {guestMonth && (
        <section aria-labelledby="guests-month" className={cardClass} data-testid="guests-month">
          <h2 id="guests-month" className="text-h3 font-semibold text-loyal-blue">
            Guests in {guestMonth.month}: {guestMonth.total}
          </h2>
          <p className="mt-1 text-small text-ink-soft">Guests whose visit date is this month, by how far they have come.</p>
          <ul className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
            {GUEST_STAGES.map((st) => (
              <li key={st}>
                <Link href={`/admin/guests?stage=${st}`} className="flex min-h-11 items-baseline gap-2 font-semibold text-ink hover:text-loyal-blue" data-testid={`guests-month-${st}`}>
                  <span className="font-heading text-h2 font-bold text-loyal-blue tabular-nums">{guestMonth[st]}</span>
                  {GUEST_STAGE_LABELS[st]}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      {weekly && <WeeklyPanel panel={weekly} testAction={sendWeeklyTest} />}
    </div>
  );
}
