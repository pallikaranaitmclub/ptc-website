import type { Metadata } from "next";
import Link from "next/link";
import { EmptyState, Notice, PageHeading, cardClass, linkClass } from "@/components/admin/ui";
import { formatCalendarDate } from "@/lib/datetime";
import { daySession } from "@/lib/meeting-day/runtime";
import { membersWithoutRole, roleMixLine, type RoleCoverage } from "@/lib/recap/role-report";
import { adminPageData } from "../../_lib";

export const metadata: Metadata = { title: "Role report" };

const day = (ymd: string) => formatCalendarDate(ymd, "dayMonthYear");
const known = (c: RoleCoverage) => `${c.withRoles} of ${c.total} ${c.total === 1 ? "meeting" : "meetings"}`;

export default async function RoleReportPage() {
  const admin = await adminPageData();
  if (!admin) return null;
  // Read through the admin's own session (admin_role_report).
  const session = await daySession();
  const report = session.state === "signed_in" ? await session.doors.roleReport().catch(() => null) : null;
  const heading = <PageHeading title="Role report" intro="How many roles each member took in the last 3 and 6 months, and who took none. Only admins see this page." />;
  if (!report) {
    return (
      <div className="space-y-6">
        {heading}
        <Notice tone="error">The report could not be read. Please try again in a few minutes.</Notice>
      </div>
    );
  }
  const without = membersWithoutRole(report);
  const { three, six } = report.coverage;
  return (
    <div className="space-y-6">
      {heading}

      <section aria-labelledby="coverage-title" className={`${cardClass} space-y-2`} data-testid="role-coverage">
        <h2 id="coverage-title" className="text-h3 font-semibold text-loyal-blue">
          What is counted
        </h2>
        <ul className="space-y-1">
          <li>
            <span className="font-semibold">Last 3 months</span> (since {day(report.threeFrom)}): roles known for {known(three)}
          </li>
          <li>
            <span className="font-semibold">Last 6 months</span> (since {day(report.sixFrom)}): roles known for {known(six)}
          </li>
        </ul>
        {six.withRoles < six.total && (
          <p className="font-semibold text-true-maroon">Some meetings have no roles on the website, so a member may have taken more roles than shown here.</p>
        )}
      </section>

      <section aria-labelledby="without-title" className={`${cardClass} space-y-3`} data-testid="without-role">
        <h2 id="without-title" className="text-h3 font-semibold text-loyal-blue">
          No role in the last 3 months ({without.length} of {report.members.length})
        </h2>
        {without.length === 0 ? (
          <p className="text-ink-soft">Every member took a role.</p>
        ) : (
          <ul className="divide-y divide-cool-gray">
            {without.map((m) => (
              <li key={m.id} className="py-2">
                <Link href={`/admin/people/${m.id}`} className={`${linkClass} inline-flex min-h-11 items-center`}>
                  {m.name}
                </Link>
                <p className="text-small text-ink-soft">
                  {m.sixToo ? "None in 6 months either." : `${m.six} in the last 6 months.`} {m.lastRoleOn ? `Last role: ${day(m.lastRoleOn)}.` : "No role on the website yet."}
                </p>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="counts-title" className={cardClass} data-testid="role-counts">
        <h2 id="counts-title" className="text-h3 font-semibold text-loyal-blue">
          Roles per member
        </h2>
        {report.members.length === 0 ? (
          <div className="mt-3">
            <EmptyState>No members yet. Add them under People.</EmptyState>
          </div>
        ) : (
          <table className="mt-3 w-full text-left">
            <caption className="sr-only">Roles per member in the last 3 and 6 months, most first</caption>
            <thead>
              <tr className="border-b border-cool-gray text-small">
                <th scope="col" className="py-2 pr-3 font-semibold">Member</th>
                <th scope="col" className="py-2 pr-3 text-right font-semibold">3 months</th>
                <th scope="col" className="py-2 text-right font-semibold">6 months</th>
              </tr>
            </thead>
            <tbody>
              {report.members.map((m) => {
                const mix = roleMixLine(m.mix);
                return (
                  <tr key={m.id} className="border-b border-fair-gray align-top last:border-0">
                    <th scope="row" className="py-2 pr-3 font-normal">
                      <span className="font-semibold">{m.name}</span>
                      {mix && <span className="block text-small text-ink-soft">{mix}</span>}
                    </th>
                    <td className="py-2 pr-3 text-right tabular-nums">{m.three}</td>
                    <td className="py-2 text-right tabular-nums">{m.six}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </section>

      {report.unlinked.length > 0 && (
        <section aria-labelledby="unlinked-title" className={`${cardClass} space-y-3`} data-testid="unlinked-names">
          <h2 id="unlinked-title" className="text-h3 font-semibold text-loyal-blue">
            T360 names not linked to a member
          </h2>
          <p className="text-ink-soft">These roles are not in the counts above, because the website does not know whose they are.</p>
          <ul className="space-y-1">
            {report.unlinked.map((u) => (
              <li key={u.name ?? ""}>
                <span className="font-semibold">{u.name ?? "Name no longer kept"}</span>: {u.three} in 3 months, {u.six} in 6 months
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
