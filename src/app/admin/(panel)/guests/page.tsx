import type { Metadata } from "next";
import Link from "next/link";
import { DeleteButton } from "@/components/admin/ClubForms";
import { GuestStageForm } from "@/components/admin/GuestForms";
import { HandledToggle } from "@/components/admin/Toggles";
import { EmptyState, PageHeading, PhoneLinks, cardClass } from "@/components/admin/ui";
import { buttonClasses } from "@/components/ui/Button";
import { formatCalendarDate, formatInIndia } from "@/lib/datetime";
import type { GuestRegistration, Rsvp } from "@/lib/admin/types";
import { rateUrlFor } from "@/lib/feedback/links";
import type { MeetingRoomCode } from "@/lib/admin/types";
import { GUEST_MESSAGE_LABELS, guestWhatsappText, guestWhatsappUrl, type GuestContext } from "@/lib/guests/messages";
import { GUEST_MESSAGES, GUEST_STAGES } from "@/lib/guests/planner";
import { guestClub } from "@/lib/guests/runtime";
import { GUEST_STAGE_LABELS, parseStageFilter, stageDefaultDate } from "@/lib/guests/stages";
import { siteUrl } from "@/lib/site";
import { serverNow } from "@/lib/test-clock";
import { readWeeklyConfig } from "@/lib/weekly/config";
import { setGuestStage } from "../../_actions/guests";
import { deleteGuest, setGuestHandled } from "../../_actions/inbox";
import { adminPageData, one } from "../../_lib";

export const metadata: Metadata = { title: "Guests and RSVPs" };

const ALERT: Record<string, string> = { sent: "Alert email sent", failed: "Alert email failed", pending: "Alert email not sent yet" };

function groupByMeeting(rsvps: Rsvp[]) {
  const groups = new Map<string, { title: string; startsAt: string | null; rows: Rsvp[] }>();
  for (const r of rsvps) {
    const g = groups.get(r.meetingId) ?? {
      title: r.meetingNumber ? `Meeting #${r.meetingNumber}${r.meetingTitle && r.meetingTitle !== `Meeting #${r.meetingNumber}` ? `: ${r.meetingTitle}` : ""}` : "Unknown meeting",
      startsAt: r.meetingStartsAt,
      rows: [],
    };
    g.rows.push(r);
    groups.set(r.meetingId, g);
  }
  return [...groups.entries()].sort((a, b) => Date.parse(b[1].startsAt ?? "0") - Date.parse(a[1].startsAt ?? "0"));
}

/** What the guest emails did for one guest, in plain words. */
function emailLine(g: GuestRegistration): string {
  if (!g.email) return "No email given";
  if (g.emailsStopped) return "Stopped by the guest";
  const sent = g.emailsSent.map((m) => GUEST_MESSAGE_LABELS[m]).join(", ");
  return `${sent ? `Sent: ${sent}` : "None sent yet"}${g.emailOptIn ? "" : ". No follow-up emails (not ticked)"}`;
}

/** " (came 13 December 2026, joined 3 January 2027)" */
function stageDates(g: GuestRegistration): string {
  const dates = [
    g.cameOn && `came ${formatCalendarDate(g.cameOn, "dayMonthYear")}`,
    g.cameAgainOn && `came again ${formatCalendarDate(g.cameAgainOn, "dayMonthYear")}`,
    g.joinedOn && `joined ${formatCalendarDate(g.joinedOn, "dayMonthYear")}`,
  ].filter(Boolean);
  return g.stage === "registered" || dates.length === 0 ? "" : ` (${dates.join(", ")})`;
}

/** One-tap WhatsApp texts (plain wa.me links: the admin's phone sends them). */
function WhatsappButtons({ g, ctx, rooms }: { g: GuestRegistration; ctx: GuestContext; rooms: MeetingRoomCode[] }) {
  // The thank-you asks how it went: the room of the meeting the guest came to, while it still takes ratings.
  const rateUrl = rateUrlFor(rooms, g.cameOn ?? null, ctx.now ?? new Date(), ctx.siteUrl);
  const links = GUEST_MESSAGES.map((m) => ({ m, url: guestWhatsappUrl(g.phone, guestWhatsappText(m, ctx, { fullName: g.fullName, visitDate: g.visitDate, token: null, rateUrl })) }));
  if (links.some((l) => !l.url)) return null;
  return (
    <div className="space-y-2">
      <p className="text-small font-semibold">WhatsApp {g.fullName.split(" ")[0]}:</p>
      <ul className="flex flex-wrap gap-2" aria-label={`WhatsApp messages for ${g.fullName}`}>
        {links.map((l) => (
          <li key={l.m}>
            <a href={l.url!} className={buttonClasses("secondary", "min-h-11 px-4 py-2 text-small")} data-testid={`wa-${l.m}`}>
              {GUEST_MESSAGE_LABELS[l.m]}
              <span className="sr-only"> message for {g.fullName}</span>
            </a>
          </li>
        ))}
      </ul>
    </div>
  );
}

export default async function GuestsPage({ searchParams }: PageProps<"/admin/guests">) {
  const admin = await adminPageData();
  if (!admin) return null;
  const filter = parseStageFilter(one((await searchParams).stage));
  const now = serverNow();
  const [all, rsvps, club, rooms] = await Promise.all([
    admin.data.listGuestRegistrations(),
    admin.data.listRsvps(),
    guestClub(),
    admin.data.meetingRoomCodes().catch(() => []),
  ]);
  const guests = filter ? all.filter((g) => g.stage === filter) : all;
  const ctx: GuestContext = { siteUrl: readWeeklyConfig(process.env).siteUrl ?? siteUrl(), club, now };
  const groups = groupByMeeting(rsvps);
  const filters = [{ stage: null, label: "All" }, ...GUEST_STAGES.map((st) => ({ stage: st, label: GUEST_STAGE_LABELS[st] }))];

  return (
    <div className="space-y-10">
      <PageHeading
        title="Guests and RSVPs"
        intro="People who asked to visit, newest first. Call or WhatsApp them, then mark them as followed up. After the meeting, mark who came."
        action={
          <Link href="/admin/guests/poster" className={buttonClasses("secondary")}>
            Club QR code for posters
          </Link>
        }
      />

      <section aria-labelledby="guests-title" className="space-y-4">
        <h2 id="guests-title" className="text-h3 font-semibold text-loyal-blue md:text-h3-lg">
          Guest registrations ({all.filter((g) => !g.handled).length} new)
        </h2>
        <nav aria-label="Show guests by stage">
          <ul className="flex flex-wrap gap-2">
            {filters.map((f) => (
              <li key={f.label}>
                <Link
                  href={f.stage ? `/admin/guests?stage=${f.stage}` : "/admin/guests"}
                  aria-current={filter === f.stage ? "page" : undefined}
                  className={buttonClasses(filter === f.stage ? "primary" : "secondary", "min-h-11 px-4 py-2 text-small")}
                >
                  {f.label} ({f.stage ? all.filter((g) => g.stage === f.stage).length : all.length})
                </Link>
              </li>
            ))}
          </ul>
        </nav>
        {guests.length === 0 ? (
          <EmptyState>
            {filter ? `No guest is at the stage ${GUEST_STAGE_LABELS[filter]}.` : "No guest has registered yet. New registrations from the Visit page show here."}
          </EmptyState>
        ) : (
          <ul className="space-y-3" aria-label="Guest registrations">
            {guests.map((g) => (
              <li key={g.id} className={`${cardClass} space-y-3`} data-testid="guest-row">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <p className="font-heading text-h3 font-semibold text-ink">{g.fullName}</p>
                  <p className="font-semibold">{g.handled ? "Followed up" : "New"}</p>
                </div>
                <dl className="grid gap-x-6 gap-y-1 text-small sm:grid-cols-2">
                  <div>
                    <dt className="inline font-semibold">Wants to visit: </dt>
                    <dd className="inline">{formatCalendarDate(g.visitDate)}</dd>
                  </div>
                  <div>
                    <dt className="inline font-semibold">Heard about us: </dt>
                    <dd className="inline">{g.heardFrom ?? "Not given"}</dd>
                  </div>
                  <div>
                    <dt className="inline font-semibold">Invited by: </dt>
                    <dd className="inline" data-testid="guest-invited-by">
                      {g.invitedBy?.name ?? "Not through a member's link"}
                    </dd>
                  </div>
                  <div>
                    <dt className="inline font-semibold">Stage: </dt>
                    <dd className="inline" data-testid="guest-stage">
                      {GUEST_STAGE_LABELS[g.stage]}
                      {stageDates(g)}
                    </dd>
                  </div>
                  <div>
                    <dt className="inline font-semibold">Registered: </dt>
                    <dd className="inline">
                      {formatInIndia(g.createdAt, "shortDate")}, {formatInIndia(g.createdAt, "time")}
                    </dd>
                  </div>
                  <div>
                    <dt className="inline font-semibold">Email to the team: </dt>
                    <dd className="inline">{ALERT[g.alertStatus]}</dd>
                  </div>
                  {g.email && (
                    <div className="sm:col-span-2">
                      <dt className="inline font-semibold">Email: </dt>
                      <dd className="inline break-all">{g.email}</dd>
                    </div>
                  )}
                  <div className="sm:col-span-2">
                    <dt className="inline font-semibold">Guest emails: </dt>
                    <dd className="inline">{emailLine(g)}</dd>
                  </div>
                </dl>
                <PhoneLinks phone={g.phone} />
                <WhatsappButtons g={g} ctx={ctx} rooms={rooms} />
                <GuestStageForm
                  id={g.id}
                  name={g.fullName}
                  stage={g.stage}
                  date={stageDefaultDate(g.stage === "registered" ? "came" : g.stage === "came" ? "came_again" : "joined", g, now)}
                  action={setGuestStage}
                />
                <HandledToggle id={g.id} handled={g.handled} action={setGuestHandled} doneLabel="Mark as followed up" name={g.fullName} />
                <DeleteButton
                  id={g.id}
                  action={deleteGuest}
                  what="registration"
                  name={g.fullName}
                  note={`This removes ${g.fullName}'s registration from the admin pages for good. It cannot be undone.`}
                />
              </li>
            ))}
          </ul>
        )}
      </section>

      <section id="rsvps" aria-labelledby="rsvps-title" className="space-y-4">
        <h2 id="rsvps-title" className="text-h3 font-semibold text-loyal-blue md:text-h3-lg">
          RSVPs
        </h2>
        {groups.length === 0 ? (
          <EmptyState>No RSVPs yet. RSVPs from the 100th Milestone Meeting page show here.</EmptyState>
        ) : (
          groups.map(([meetingId, g]) => {
            const total = g.rows.reduce((s, r) => s + r.partySize, 0);
            return (
              <section key={meetingId} aria-label={g.title} className={`${cardClass} space-y-3`} data-testid="rsvp-group">
                <h3 className="font-heading font-semibold text-ink">
                  {g.title}: <span data-testid="rsvp-total">{total}</span> people from {g.rows.length} {g.rows.length === 1 ? "RSVP" : "RSVPs"}
                </h3>
                <ul className="divide-y divide-cool-gray">
                  {g.rows.map((r) => (
                    <li key={r.id} className="space-y-2 py-3">
                      <p>
                        <span className="font-semibold">{r.fullName}</span>, {r.attendeeType === "member" ? "member" : "guest"}, {r.partySize}{" "}
                        {r.partySize === 1 ? "person" : "people"}
                      </p>
                      <PhoneLinks phone={r.phone} />
                    </li>
                  ))}
                </ul>
              </section>
            );
          })
        )}
      </section>
    </div>
  );
}
