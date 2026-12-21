"use client";

import { useActionState, useId, useRef, useState } from "react";
import { Notice, cardClass } from "@/components/admin/ui";
import { FieldError, inputBase, inputBorder } from "@/components/forms/Fields";
import { CopyButton } from "@/components/room/CopyButton";
import { buttonClasses } from "@/components/ui/Button";
import { IDLE, type AdminActionState } from "@/lib/admin/action-state";
import { ahWhatsappText } from "@/lib/meeting-day/logic";
import { DAY_MESSAGES } from "@/lib/meeting-day/messages";
import { FILLER_LABELS, FILLER_WORDS, type AhRow, type FillerCounts, type FillerWord } from "@/lib/meeting-day/types";

/**
 * The Ah-Counter's screen: one row per speaker, a big plus button for each
 * filler word and a small minus. Every tap is saved at once; a tap that does
 * not reach the server says so and the count stays as it was.
 */

type FormAction = (state: AdminActionState, fd: FormData) => Promise<AdminActionState>;
type Bump = (rowKey: string, word: FillerWord, delta: 1 | -1) => Promise<{ ok: true; counts: FillerCounts } | { ok: false; message: string }>;

export function AhSheet({ meetingNumber, rows, bump, add, remove }: { meetingNumber: number; rows: AhRow[]; bump: Bump; add: FormAction; remove: FormAction }) {
  const [counts, setCounts] = useState<Record<string, FillerCounts>>({});
  const view = rows.map((r) => ({ ...r, counts: counts[r.rowKey] ?? r.counts }));
  const report = ahWhatsappText(meetingNumber, view);
  return (
    <div className="space-y-6">
      {view.length === 0 ? (
        <Notice tone="info">No roles are booked yet. Add a row below.</Notice>
      ) : (
        <ol className="space-y-4">
          {view.map((r) => (
            <AhRowCard key={r.rowKey} row={r} bump={bump} onCounts={(c) => setCounts((s) => ({ ...s, [r.rowKey]: c }))} remove={remove} />
          ))}
        </ol>
      )}
      <AddRow add={add} />
      <section aria-labelledby="ah-report" className={`${cardClass} space-y-3`}>
        <h2 id="ah-report" className="text-h3 font-semibold text-loyal-blue">
          Report
        </h2>
        <p className="rounded-card bg-fair-gray p-3 text-small whitespace-pre-line" data-testid="ah-report-text">
          {report}
        </p>
        <CopyButton text={report} label="Copy for WhatsApp" />
      </section>
    </div>
  );
}

function AhRowCard({ row, bump, onCounts, remove }: { row: AhRow; bump: Bump; onCounts: (c: FillerCounts) => void; remove: FormAction }) {
  const [error, setError] = useState<string | null>(null);
  const [removeState, removeRow, removing] = useActionState(remove, IDLE);
  // Taps are sent one after another, in order, so quick taps are all counted.
  const queue = useRef<Promise<void>>(Promise.resolve());

  function tap(word: FillerWord, delta: 1 | -1) {
    queue.current = queue.current.then(async () => {
      const r = await bump(row.rowKey, word, delta).catch(() => ({ ok: false as const, message: DAY_MESSAGES.notSaved }));
      if (r.ok) {
        setError(null);
        onCounts(r.counts);
      } else {
        setError(r.message || DAY_MESSAGES.notSaved);
      }
    });
  }

  return (
    <li className={`${cardClass} space-y-3`} data-testid="ah-row">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-h3 font-semibold text-ink">{row.name}</h2>
        <span className="font-semibold" data-testid="ah-total">
          Total {row.counts.total}
        </span>
      </div>
      {error && (
        <p role="alert" className="text-small font-semibold text-true-maroon">
          {error}
        </p>
      )}
      <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        {FILLER_WORDS.map((w) => (
          <li key={w} className="flex items-stretch gap-1">
            <button
              type="button"
              onClick={() => tap(w, 1)}
              aria-label={`Add one ${FILLER_LABELS[w]} for ${row.name}`}
              className="flex min-h-14 flex-1 items-center justify-between gap-2 rounded-button bg-loyal-blue px-3 py-2 text-left font-heading font-semibold text-white active:translate-y-px"
            >
              <span>+ {FILLER_LABELS[w]}</span>
              <span className="tabular-nums" data-testid={`count-${w}`}>
                {row.counts[w]}
              </span>
            </button>
            <button
              type="button"
              onClick={() => tap(w, -1)}
              disabled={row.counts[w] === 0}
              aria-label={`Take one ${FILLER_LABELS[w]} off for ${row.name}`}
              className="min-h-11 min-w-11 rounded-button border border-ink-soft bg-white px-2 text-ink disabled:opacity-40"
            >
              &minus;
            </button>
          </li>
        ))}
      </ul>
      {row.added && row.entryId && (
        <form action={removeRow}>
          <input type="hidden" name="entry_id" value={row.entryId} />
          <button type="submit" disabled={removing} aria-label={`Remove ${row.name}`} className={buttonClasses("secondary", "min-h-11 px-4 py-2 text-small")}>
            {removing ? "Removing..." : "Remove row"}
          </button>
          {removeState.status === "error" && <p className="mt-1 text-small font-semibold text-true-maroon">{removeState.message}</p>}
        </form>
      )}
    </li>
  );
}

function AddRow({ add }: { add: FormAction }) {
  const [state, run, pending] = useActionState(add, IDLE);
  const id = useId();
  return (
    <section aria-labelledby={`${id}-title`} className={`${cardClass} space-y-3`}>
      <h2 id={`${id}-title`} className="text-h3 font-semibold text-loyal-blue">
        Add a row
      </h2>
      <form action={run} className="space-y-3">
        {state.status !== "idle" && <Notice tone={state.status === "ok" ? "ok" : "error"}>{state.message}</Notice>}
        <div>
          <label htmlFor={`${id}-name`} className="block font-semibold text-ink">
            Name
          </label>
          <input id={`${id}-name`} name="name" maxLength={100} autoComplete="off" className={`mt-2 ${inputBase} ${inputBorder}`} aria-invalid={state.fieldErrors.name ? true : undefined} />
          <FieldError id={`${id}-name-error`}>{state.fieldErrors.name}</FieldError>
        </div>
        <button type="submit" disabled={pending} className={buttonClasses("secondary", "w-full sm:w-auto")}>
          {pending ? "Adding..." : "Add row"}
        </button>
      </form>
    </section>
  );
}
