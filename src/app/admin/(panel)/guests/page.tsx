import type { Metadata } from "next";
import { DeleteButton } from "@/components/admin/ClubForms";
import { HandledToggle } from "@/components/admin/Toggles";
import { EmptyState, PageHeading, PhoneLinks, cardClass } from "@/components/admin/ui";
import { formatCalendarDate, formatInIndia } from "@/lib/datetime";
import type { Rsvp } from "@/lib/admin/types";
import { deleteGuest, setGuestHandled } from "../../_actions/inbox";
import { adminPageData } from "../../_lib";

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

export default async function GuestsPage() {
  const admin = await adminPageData();
  if (!admin) return null;
  const [guests, rsvps] = await Promise.all([admin.data.listGuestRegistrations(), admin.data.listRsvps()]);
  const groups = groupByMeeting(rsvps);

  return (
    <div className="space-y-10">
      <PageHeading title="Guests and RSVPs" intro="People who asked to visit, newest first. Call or WhatsApp them, then mark them as followed up." />

      <section aria-labelledby="guests-title" className="space-y-4">
        <h2 id="guests-title" className="text-h3 font-semibold text-loyal-blue md:text-h3-lg">
          Guest registrations ({guests.filter((g) => !g.handled).length} new)
        </h2>
        {guests.length === 0 ? (
          <EmptyState>No guest has registered yet. New registrations from the Visit page show here.</EmptyState>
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
                </dl>
                <PhoneLinks phone={g.phone} message={`Hi ${g.fullName}, this is Pallikaranai Toastmasters Club. Thank you for registering to visit us.`} />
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
