import type { Metadata } from "next";
import Link from "next/link";
import { SpecialDaysAlertForms } from "@/components/admin/SpecialDaysAlertForms";
import { EmptyState, PageHeading, cardClass, linkClass } from "@/components/admin/ui";
import { CopyButton } from "@/components/room/CopyButton";
import { siteUrl } from "@/lib/site";
import { ALERT_EMAIL_KEY, KIND_LABELS, NO_SPECIAL_DAYS, entriesBetween, formatMonthDay, indiaDate } from "@/lib/special-days/dates";
import { askText, dayOf, wishLink } from "@/lib/special-days/messages";
import { serverNow } from "@/lib/test-clock";
import { readWeeklyConfig } from "@/lib/weekly/config";
import { saveSpecialDaysAlertEmail, sendSpecialDaysTest } from "../../_actions/special-days";
import { adminPageData } from "../../_lib";

export const metadata: Metadata = { title: "Birthdays" };

const AHEAD = 30;

export default async function BirthdaysPage() {
  const admin = await adminPageData();
  if (!admin) return null;
  const [people, days, settings] = await Promise.all([admin.data.listPeople(), admin.data.listSpecialDays(), admin.data.listSettings()]);
  const members = people.filter((p) => p.kind === "member").map((p) => ({ id: p.id, fullName: p.fullName, phone: p.phone, ...(days.find((d) => d.personId === p.id)?.days ?? NO_SPECIAL_DAYS) }));
  const today = indiaDate(serverNow());
  const coming = entriesBetween(members, today, AHEAD);
  const missing = members.filter((m) => !m.birthday && !m.anniversary);
  const given = members.filter((m) => m.birthday || m.anniversary);
  const saved = settings.find((s) => s.key === ALERT_EMAIL_KEY)?.value;
  const ask = askText(readWeeklyConfig(process.env).siteUrl ?? siteUrl());
  return (
    <div className="space-y-6">
      <PageHeading title="Birthdays" intro="Members' birthdays and wedding anniversaries. Day and month only, seen only by admins and the member. Members add their own on My profile; tap a name to add or correct them here." />

      <section aria-labelledby="coming-title" className={`${cardClass} space-y-3`} data-testid="coming-up">
        <h2 id="coming-title" className="text-h3 font-semibold text-loyal-blue">
          Next {AHEAD} days
        </h2>
        {coming.length === 0 ? (
          <p className="text-ink-soft">Nobody in the next {AHEAD} days.</p>
        ) : (
          <ul className="divide-y divide-cool-gray">
            {coming.map((e) => {
              const link = wishLink(e);
              return (
                <li key={`${e.date} ${e.kind} ${e.name}`} className="flex flex-wrap items-center justify-between gap-x-4 py-2">
                  <span>
                    <span className="font-semibold">{e.date === today ? "Today" : dayOf(e.date)}</span>: {e.name}, {KIND_LABELS[e.kind].toLowerCase()}
                  </span>
                  {link && (
                    <a href={link} className={`${linkClass} inline-flex min-h-11 items-center`}>
                      Wish on WhatsApp<span className="sr-only"> ({e.name})</span>
                    </a>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <SpecialDaysAlertForms key={typeof saved === "string" ? saved : ""} email={typeof saved === "string" ? saved : ""} saveAction={saveSpecialDaysAlertEmail} testAction={sendSpecialDaysTest} />

      <section aria-labelledby="missing-title" className={`${cardClass} space-y-3`} data-testid="missing-dates">
        <h2 id="missing-title" className="text-h3 font-semibold text-loyal-blue">
          No dates yet ({missing.length} of {members.length})
        </h2>
        {missing.length === 0 ? (
          <p className="text-ink-soft">Every member has given a date.</p>
        ) : (
          <>
            <ul className="flex flex-wrap gap-x-4">
              {missing.map((m) => (
                <li key={m.id}>
                  <Link href={`/admin/people/${m.id}#special-days`} className={`${linkClass} inline-flex min-h-11 items-center`}>
                    {m.fullName}
                  </Link>
                </li>
              ))}
            </ul>
            <p className="font-semibold">Message for the club group</p>
            <p className="rounded-card bg-fair-gray p-3 text-small whitespace-pre-line">{ask}</p>
            <CopyButton text={ask} label="Copy for WhatsApp" />
          </>
        )}
      </section>

      <section aria-labelledby="all-title" className={`${cardClass} space-y-3`} data-testid="all-dates">
        <h2 id="all-title" className="text-h3 font-semibold text-loyal-blue">
          All dates
        </h2>
        {given.length === 0 ? (
          <EmptyState>No member has given a date yet.</EmptyState>
        ) : (
          <ul className="divide-y divide-cool-gray">
            {given.map((m) => (
              <li key={m.id} className="py-2">
                <Link href={`/admin/people/${m.id}#special-days`} className={`${linkClass} inline-flex min-h-11 items-center`}>
                  {m.fullName}
                </Link>
                <p className="text-small text-ink-soft">
                  Birthday: {m.birthday ? formatMonthDay(m.birthday) : "not given"}. Wedding anniversary: {m.anniversary ? formatMonthDay(m.anniversary) : "not given"}.
                </p>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
