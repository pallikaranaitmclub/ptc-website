import Link from "next/link";
import { CopyText } from "@/components/admin/AgendaEditor";
import { Notice, cardClass, linkClass } from "@/components/admin/ui";
import { WeeklyTestButton } from "@/components/admin/WeeklyForms";
import type { AdminActionState } from "@/lib/admin/action-state";
import { formatInIndia } from "@/lib/datetime";
import type { WeeklyPanel as Panel } from "@/lib/weekly/admin-panel";
import type { WeeklyRunOutcome } from "@/lib/weekly/store";
import { MESSAGE_LABELS } from "@/lib/weekly/messages";

type Action = (prev: AdminActionState, fd: FormData) => Promise<AdminActionState>;

const OUTCOMES: Record<WeeklyRunOutcome, string> = {
  ok: "Sent",
  nothing_due: "Nothing to send that day",
  some_failed: "Some emails failed; they are tried again at the next run",
  partial: "Ran out of time; the rest go at the next run",
  off: "Weekly emails are off",
  not_configured: "Not set up yet (email settings missing)",
  failed: "The run failed",
};

/** The dashboard's "This week": all four messages to copy or preview, and the newest run (counts and codes only). */
export function WeeklyPanel({ panel, testAction }: { panel: Panel; testAction: Action }) {
  const run = panel.lastRun;
  return (
    <section aria-labelledby="this-week" className={`${cardClass} space-y-5`} data-testid="this-week">
      <h2 id="this-week" className="text-h3 font-semibold text-loyal-blue">
        This week
      </h2>
      <p>
        Weekly emails are <strong>{panel.enabled ? "on" : "off"}</strong>.{" "}
        <Link href="/admin/settings#weekly" className={linkClass}>
          Change in Settings
        </Link>
      </p>
      <div data-testid="weekly-last-run">
        {run ? (
          <p>
            Last run: {formatInIndia(run.ranAt, "shortDate")}, {formatInIndia(run.ranAt, "time")}. {OUTCOMES[run.outcome]}
            {run.message ? ` (${MESSAGE_LABELS[run.message]}, Meeting #${run.meetingNumber})` : ""}. {run.sent} sent, {run.failed} failed
            {run.codes.length > 0 ? `. Codes: ${run.codes.join(", ")}` : ""}.
          </p>
        ) : (
          <p>The weekly emails have not run yet.</p>
        )}
      </div>
      {panel.meeting ? (
        <>
          <p>
            Meeting #{panel.meeting.number}, {formatInIndia(panel.meeting.startsAt, "date")}.{" "}
            {panel.today ? `Today's message: ${MESSAGE_LABELS[panel.today]}.` : "No message is due today."}
          </p>
          <ul className="space-y-4">
            {panel.messages.map((m) => {
              const count = panel.counts.find((c) => c.message === m.message);
              return (
                <li key={m.message} className="space-y-3 border-t border-cool-gray pt-4" data-testid={`weekly-${m.message}`}>
                  <h3 className="font-semibold text-ink">
                    {m.label} <span className="font-normal text-ink-soft">(from {m.sendsOn})</span>
                  </h3>
                  <p className="text-small">
                    Would go to {m.recipients} {m.recipients === 1 ? "member" : "members"}.
                    {count ? ` Sent so far: ${count.sent}.` : ""}
                    {count && count.failed > 0 ? ` Failed: ${count.failed} (tried again at the next run).` : ""}
                    {count && count.sending > 0 ? ` Sending now: ${count.sending}.` : ""}
                  </p>
                  <CopyText id={`weekly-wa-${m.message}`} label={`Copy WhatsApp text: ${m.label}`} hint="For the club WhatsApp group." text={m.whatsapp} />
                  <details>
                    <summary className="inline-flex min-h-11 cursor-pointer items-center font-semibold text-loyal-blue">
                      Email preview<span className="sr-only"> ({m.label})</span>
                    </summary>
                    <div className="mt-2 rounded-card bg-cool-gray/30 p-3">
                      <p className="font-semibold">{m.email.subject}</p>
                      <pre className="mt-2 whitespace-pre-wrap break-words font-body text-small">{m.email.text}</pre>
                    </div>
                  </details>
                  <WeeklyTestButton message={m.message} label={m.label} action={testAction} />
                </li>
              );
            })}
          </ul>
        </>
      ) : (
        <Notice tone="info">No upcoming meeting is booked on the website, so there is nothing to send.</Notice>
      )}
    </section>
  );
}
