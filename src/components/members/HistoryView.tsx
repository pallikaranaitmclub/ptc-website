import Link from "next/link";
import { cardClass, linkClass } from "@/components/admin/ui";
import { formatInIndia } from "@/lib/datetime";
import { CATEGORY_LABELS } from "@/lib/feedback/types";
import { historySummary, historySummaryLine, pathwaysProgress } from "@/lib/recap/text";
import type { HistoryRole, PersonHistory } from "@/lib/recap/types";

/** An India date (YYYY-MM-DD) as "21 Dec 2026". */
const day = (ymd: string) => formatInIndia(`${ymd}T06:30:00.000Z`, "shortDate");

function meetingLabel(number: number | null, date: string) {
  return number !== null ? `Meeting #${number}, ${day(date)}` : day(date);
}

function roleDetails(r: HistoryRole): string | null {
  const bits = [r.pathwaysPath, r.pathwaysLevel !== null ? `Level ${r.pathwaysLevel}` : null, r.project].filter((x): x is string => Boolean(x));
  return bits.length > 0 ? bits.join(", ") : null;
}

/**
 * A person's club record (member_my_history or admin_member_history): the
 * summary line, speeches by Pathways path, every role newest first, and the
 * awards. Read from the roles, the vote winners, the check-ins and the
 * awards; meetings before the website took over show once T360 history is
 * imported.
 */
export function HistoryView({ history, title, id, empty }: { history: PersonHistory | null; title: string; id: string; empty: string }) {
  const summary = history ? historySummary(history) : null;
  const paths = history ? pathwaysProgress(history) : [];
  const awards = history ? [...history.wins.map((w) => ({ key: `w-${w.meetingNumber}-${w.category}`, label: CATEGORY_LABELS[w.category], when: meetingLabel(w.meetingNumber, w.meetingDate), date: w.meetingDate })), ...history.awards.map((a, i) => ({ key: `a-${i}`, label: a.title, when: a.meetingNumber !== null ? meetingLabel(a.meetingNumber, a.awardedOn) : day(a.awardedOn), date: a.awardedOn }))].sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0)) : [];
  const nothing = !history || (history.roles.length === 0 && history.attendance.length === 0 && awards.length === 0);
  return (
    <section aria-labelledby={id} className={`${cardClass} mt-8 space-y-4`} data-testid="history">
      <h2 id={id} className="text-h3 font-semibold text-loyal-blue">
        {title}
      </h2>
      {nothing || !summary ? (
        <p className="text-ink-soft">{empty}</p>
      ) : (
        <>
          <p className="font-semibold" data-testid="history-summary">
            {historySummaryLine(summary)}
          </p>
          {paths.length > 0 && (
            <div className="space-y-2">
              <h3 className="font-heading font-semibold text-ink">Speeches by Pathways path</h3>
              <ul className="space-y-1">
                {paths.map((p) => (
                  <li key={p.path}>
                    {p.path}: {p.speeches} {p.speeches === 1 ? "speech" : "speeches"}
                    {p.highestLevel !== null && <span className="text-ink-soft">, up to Level {p.highestLevel}</span>}
                  </li>
                ))}
              </ul>
            </div>
          )}
          {awards.length > 0 && (
            <div className="space-y-2">
              <h3 className="font-heading font-semibold text-ink">Awards</h3>
              <ul className="space-y-1" data-testid="history-awards">
                {awards.map((a) => (
                  <li key={a.key}>
                    <span className="font-semibold">{a.label}</span> <span className="text-ink-soft">({a.when})</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {history.roles.length > 0 && (
            <div className="space-y-2">
              <h3 className="font-heading font-semibold text-ink">Roles</h3>
              <ul className="divide-y divide-cool-gray" data-testid="history-roles">
                {history.roles.map((r, i) => {
                  const details = roleDetails(r);
                  return (
                    <li key={`${r.meetingDate}-${r.roleName}-${i}`} className="py-2">
                      {r.meetingNumber !== null ? (
                        <Link href={`/meetings/${r.meetingNumber}`} className={`${linkClass} inline-flex min-h-11 items-center`}>
                          {meetingLabel(r.meetingNumber, r.meetingDate)}
                        </Link>
                      ) : (
                        <p className="text-ink-soft">{day(r.meetingDate)}</p>
                      )}
                      <p>
                        {r.roleName}
                        {r.speechTitle && <span>: &ldquo;{r.speechTitle}&rdquo;</span>}
                      </p>
                      {details && <p className="text-small text-ink-soft">{details}</p>}
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
        </>
      )}
    </section>
  );
}
