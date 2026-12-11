import { adminRoleGroups, roleStatusText, syncStatusNotice, type T360Match } from "@/lib/admin/role-board";
import type { AdminMeetingRole, T360SyncSummary } from "@/lib/admin/types";
import { t360AgendaUrl } from "@/lib/roles/board";
import { cleanRoleText } from "@/lib/roles/roles";
import { Notice, cardClass, linkClass } from "./ui";

/**
 * The role board on the admin screens (spec "PTC role board", AC8, AC11).
 * Read only: the scheduled sync copies T360 into the site. Every text from
 * T360 is rendered as text only.
 */

/** Last T360 update, or the warning when the scheduled sync is late. */
export function T360SyncStatus({ summary, now }: { summary: T360SyncSummary | null; now: Date }) {
  if (summary === null) return <Notice tone="info">The T360 update times could not be read right now. Please reload the page.</Notice>;
  const notice = syncStatusNotice(now, summary);
  return (
    <div data-testid="t360-sync">
      <Notice tone={notice.tone}>{notice.text}</Notice>
    </div>
  );
}

/** Every role T360 has for this meeting, grouped like the public board, with the raw T360 name and whether it is linked. */
export function T360RolesPanel({
  match,
  roles,
  summary,
  now,
}: {
  match: T360Match | null;
  roles: AdminMeetingRole[];
  summary: T360SyncSummary | null;
  now: Date;
}) {
  const groups = adminRoleGroups(roles);
  const agendaUrl = match?.kind === "one" ? t360AgendaUrl(match.meeting.agendaUrl) : null;
  return (
    <section id="t360-roles" aria-labelledby="t360-roles-title" className="space-y-4 border-t border-cool-gray pt-8">
      <h2 id="t360-roles-title" className="text-h2 font-semibold text-loyal-blue">
        Roles from T360
      </h2>
      <p className="text-small text-ink-soft">
        Copied from T360 by the T360 sync; members still book in T360. Only admins see the names as T360 has them. On the website a booked role
        shows the member&rsquo;s name only when their T360 name is linked to a person in People whose &quot;Show this person on the website&quot; is on.
        To link someone, set their Name in T360 in People; the next update links their bookings.
      </p>
      <T360SyncStatus summary={summary} now={now} />
      {match === null ? (
        <p>The roles from T360 could not be read right now. Please reload the page.</p>
      ) : match.kind === "none" ? (
        <p>T360 has no meeting on this date yet, so the website shows no roles for it.</p>
      ) : match.kind === "several" ? (
        <p>T360 has {match.count} meetings on this date, so the website shows no roles for it. Keep one meeting per date in T360.</p>
      ) : (
        <>
          {agendaUrl && (
            <p>
              <a href={agendaUrl} className={linkClass} rel="noopener noreferrer" target="_blank">
                Open this meeting in T360<span className="sr-only"> (opens in a new tab)</span>
              </a>
            </p>
          )}
          {groups.length === 0 ? (
            <p>T360 has no roles for this meeting yet.</p>
          ) : (
            <div className="space-y-6" data-testid="t360-roles">
              {groups.map((g) => (
                <div key={g.group} className="space-y-2">
                  <h3 id={`t360-group-${g.group}`} className="text-h3 font-semibold text-loyal-blue">
                    {g.label}
                  </h3>
                  <ul className={`${cardClass} divide-y divide-cool-gray py-0 sm:py-0`} aria-labelledby={`t360-group-${g.group}`}>
                    {g.roles.map((r) => (
                      <li key={r.id} className="flex flex-col gap-1 py-3 sm:flex-row sm:justify-between sm:gap-4" data-testid="t360-role-row">
                        <span className="font-semibold">{cleanRoleText(r.roleName)}</span>
                        <span className={r.status === "booked" && r.personId === null ? "font-semibold text-true-maroon" : ""}>{roleStatusText(r)}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          )}
        </>
      )}
    </section>
  );
}
