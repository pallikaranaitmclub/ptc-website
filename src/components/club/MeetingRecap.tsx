import { cardClass, h2Class } from "@/components/club/styles";
import { Section } from "@/components/ui/Section";
import { CATEGORY_LABELS } from "@/lib/feedback/types";
import { attendanceLine } from "@/lib/recap/text";
import type { MeetingRecap as Recap } from "@/lib/recap/types";

/** What shows for a name the public may not see. */
export const HIDDEN_NAME = "Name not shown";

/** Whether the recap has anything to show. */
export function recapHasContent(r: Recap): boolean {
  return r.roles.length > 0 || r.winners.length > 0 || r.word !== null || attendanceLine(r.attendance) !== null;
}

/**
 * "At this meeting" on a past meeting's page (public_meeting_recap): the
 * winners, the attendance count, the word of the day and who did which
 * role. Names come masked from the database: a member's name only with their
 * consent, "Guest" for a guest, otherwise "Name not shown".
 */
export function MeetingRecap({ recap, tone = "white" }: { recap: Recap; tone?: "white" | "fair" }) {
  const came = attendanceLine(recap.attendance);
  return (
    <Section labelledBy="at-meeting-title" tone={tone}>
      <div data-testid="meeting-recap">
        <h2 id="at-meeting-title" className={h2Class}>
          At this meeting
        </h2>

        {recap.winners.length > 0 && (
          <>
            <h3 id="recap-winners-title" className="mt-8 text-h3 font-semibold text-loyal-blue md:text-h3-lg">
              Winners
            </h3>
            <ul className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4" aria-labelledby="recap-winners-title">
              {recap.winners.map((w) => (
                <li key={w.category} className={cardClass}>
                  <p className="font-heading text-small font-semibold tracking-wide text-true-maroon uppercase">{CATEGORY_LABELS[w.category]}</p>
                  <p className={`mt-2 font-heading text-h3 font-semibold ${w.displayName ? "text-loyal-blue" : "text-ink-soft"}`}>{w.displayName ?? HIDDEN_NAME}</p>
                </li>
              ))}
            </ul>
          </>
        )}

        {(came || recap.word) && (
          <dl className="mt-8 grid gap-6 sm:grid-cols-2">
            {came && (
              <div>
                <dt className="text-small font-semibold text-ink-soft">Who came</dt>
                <dd className="font-semibold">{came}</dd>
              </div>
            )}
            {recap.word && (
              <div>
                <dt className="text-small font-semibold text-ink-soft">Word of the day</dt>
                <dd className="font-semibold">{recap.word}</dd>
              </div>
            )}
          </dl>
        )}

        {recap.roles.length > 0 && (
          <>
            <h3 id="recap-roles-title" className="mt-10 text-h3 font-semibold text-loyal-blue md:text-h3-lg">
              Who did what
            </h3>
            <ul className="mt-4 divide-y divide-cool-gray rounded-card border border-cool-gray bg-white" aria-labelledby="recap-roles-title">
              {recap.roles.map((r, i) => (
                <li key={`${r.roleName}-${i}`} className="grid gap-1 p-4 sm:grid-cols-[14rem_1fr] sm:gap-4 md:px-6">
                  <span className="font-semibold text-ink-soft">{r.roleName}</span>
                  <span>
                    <span className={`block font-semibold ${r.displayName ? "" : "text-ink-soft"}`}>{r.displayName ?? HIDDEN_NAME}</span>
                    {r.speechTitle && <span className="block text-ink-soft">&ldquo;{r.speechTitle}&rdquo;</span>}
                  </span>
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
    </Section>
  );
}
