"use client";

import { useRouter } from "next/navigation";
import { useActionState, useEffect, useId, useState, type CSSProperties } from "react";
import { Notice, cardClass } from "@/components/admin/ui";
import { FieldError, inputBase, inputBorder } from "@/components/forms/Fields";
import { CopyButton } from "@/components/room/CopyButton";
import { buttonClasses } from "@/components/ui/Button";
import { IDLE, type AdminActionState } from "@/lib/admin/action-state";
import { formatMmSs, parseMmSs, timerColour, timerResult, timerWhatsappText, type TimerColour } from "@/lib/meeting-day/logic";
import { DAY_MESSAGES } from "@/lib/meeting-day/messages";
import { RESULT_LABELS, TIMER_KIND_LABELS, TIMER_KINDS, type TimerRow } from "@/lib/meeting-day/types";

/**
 * The Timer's screen: one row per timed speaker. Start and Stop run a
 * stopwatch whose background turns green, yellow and red at the row's limits;
 * a time can also be typed as m:ss. Every save goes to the database at once.
 */

type FormAction = (state: AdminActionState, fd: FormData) => Promise<AdminActionState>;
type Save = (input: { rowKey: string; green: number; yellow: number; red: number; duration: number | null }) => Promise<{ ok: true } | { ok: false; message: string }>;

/**
 * The timing card colours. The brand palette has no green, and a timing
 * light must read as green, yellow or red, so these three are set here only
 * (yellow and red are the brand's happy-yellow and true-maroon). The colour
 * name is always written on the card too.
 */
const SIGNAL: Record<TimerColour, CSSProperties> = {
  none: { backgroundColor: "#f5f5f5", color: "#1f2933" },
  green: { backgroundColor: "#1e6b34", color: "#ffffff" },
  yellow: { backgroundColor: "#f2df74", color: "#1f2933" },
  red: { backgroundColor: "#772432", color: "#ffffff" },
};
const SIGNAL_WORD: Record<TimerColour, string> = { none: "Not yet green", green: "Green", yellow: "Yellow", red: "Red" };

const small = buttonClasses("secondary", "min-h-11 px-4 py-2 text-small");

type Running = { rowKey: string; startedAt: number };

/** The browser clock, read only in event handlers and the tick. */
function clock(): number {
  return Date.now();
}

export function TimerSheet({ meetingNumber, rows, save, add, remove }: { meetingNumber: number; rows: TimerRow[]; save: Save; add: FormAction; remove: FormAction }) {
  const router = useRouter();
  const [running, setRunning] = useState<Running | null>(null);
  const [now, setNow] = useState(0);
  const [saved, setSaved] = useState<Record<string, Partial<TimerRow>>>({});
  const [notes, setNotes] = useState<Record<string, { ok: boolean; text: string }>>({});
  // A stopwatch time whose save failed: kept in the row's box to save again.
  const [unsaved, setUnsaved] = useState<Record<string, number>>({});

  useEffect(() => {
    if (!running) return;
    const id = window.setInterval(() => setNow(clock()), 250);
    return () => window.clearInterval(id);
  }, [running]);

  const view = rows.map((r) => ({ ...r, ...saved[r.rowKey] }));
  const active = running ? view.find((r) => r.rowKey === running.rowKey) : undefined;
  const elapsed = running ? Math.max(0, Math.floor((now - running.startedAt) / 1000)) : 0;
  const colour = active ? timerColour(elapsed, { green: active.greenSeconds, yellow: active.yellowSeconds, red: active.redSeconds }) : "none";

  async function store(row: TimerRow, change: { green: number; yellow: number; red: number; duration: number | null }) {
    const r = await save({ rowKey: row.rowKey, ...change });
    if (r.ok) {
      setSaved((s) => ({
        ...s,
        [row.rowKey]: { greenSeconds: change.green, yellowSeconds: change.yellow, redSeconds: change.red, durationSeconds: change.duration, result: timerResult(change.duration, change.green, change.red) },
      }));
      setNotes((n) => ({ ...n, [row.rowKey]: { ok: true, text: DAY_MESSAGES.saved } }));
      router.refresh();
    } else {
      setNotes((n) => ({ ...n, [row.rowKey]: { ok: false, text: r.message } }));
    }
    return r.ok;
  }

  async function storeStopwatch(row: TimerRow, duration: number) {
    const ok = await store(row, { green: row.greenSeconds, yellow: row.yellowSeconds, red: row.redSeconds, duration });
    if (!ok) {
      setUnsaved((u) => ({ ...u, [row.rowKey]: duration }));
      setNotes((n) => ({ ...n, [row.rowKey]: { ok: false, text: `${n[row.rowKey]?.text ?? ""} ${DAY_MESSAGES.stopwatchUnsaved}`.trim() } }));
    }
  }

  function start(row: TimerRow) {
    const t = clock();
    setNow(t);
    setRunning({ rowKey: row.rowKey, startedAt: t });
  }

  async function stop() {
    if (!running || !active) return;
    const duration = Math.max(0, Math.floor((clock() - running.startedAt) / 1000));
    setRunning(null);
    await storeStopwatch(active, duration);
  }

  return (
    <div className="space-y-6">
      {active && (
        <section aria-label="Stopwatch" className="space-y-3 rounded-card p-4 text-center" style={SIGNAL[colour]} data-testid="stopwatch" data-colour={colour}>
          <p className="font-semibold">{active.name}</p>
          <p className="font-heading text-[4rem] leading-none font-bold tabular-nums" aria-live="off" data-testid="stopwatch-time">
            {formatMmSs(elapsed)}
          </p>
          <p className="text-h3 font-semibold" aria-live="polite">
            {SIGNAL_WORD[colour]}
          </p>
          <button type="button" onClick={stop} className="inline-flex min-h-12 w-full items-center justify-center rounded-button border-2 border-current bg-white px-6 py-3 font-heading font-semibold text-ink">
            Stop
          </button>
        </section>
      )}

      {view.length === 0 ? (
        <Notice tone="info">No timed roles are booked yet. Add a row below.</Notice>
      ) : (
        <ol className="space-y-4">
          {view.map((r) => (
            <TimerRowCard key={r.rowKey} row={r} disabled={running !== null} onStart={() => start(r)} onSave={(c) => store(r, c)} note={notes[r.rowKey]} unsavedDuration={unsaved[r.rowKey]} remove={remove} />
          ))}
        </ol>
      )}

      <AddRow add={add} />

      <section aria-labelledby="timer-report" className={`${cardClass} space-y-3`}>
        <h2 id="timer-report" className="text-h3 font-semibold text-loyal-blue">
          Report
        </h2>
        <p className="rounded-card bg-fair-gray p-3 text-small whitespace-pre-line" data-testid="timer-report-text">
          {timerWhatsappText(meetingNumber, view)}
        </p>
        <CopyButton text={timerWhatsappText(meetingNumber, view)} label="Copy for WhatsApp" />
      </section>
    </div>
  );
}

function TimerRowCard({
  row,
  disabled,
  onStart,
  onSave,
  note,
  unsavedDuration,
  remove,
}: {
  row: TimerRow;
  disabled: boolean;
  onStart: () => void;
  onSave: (c: { green: number; yellow: number; red: number; duration: number | null }) => Promise<boolean>;
  note?: { ok: boolean; text: string };
  unsavedDuration?: number;
  remove: FormAction;
}) {
  const id = useId();
  const [time, setTime] = useState(row.durationSeconds === null ? "" : formatMmSs(row.durationSeconds));
  const [timeError, setTimeError] = useState<string | undefined>();
  const [editing, setEditing] = useState(false);
  const [limits, setLimits] = useState({ green: formatMmSs(row.greenSeconds), yellow: formatMmSs(row.yellowSeconds), red: formatMmSs(row.redSeconds) });
  const [limitsError, setLimitsError] = useState<string | undefined>();
  const [busy, setBusy] = useState(false);
  const [removeState, removeRow, removing] = useActionState(remove, IDLE);

  // A new time from the stopwatch or the server shows in the box.
  const [seenDuration, setSeenDuration] = useState(row.durationSeconds);
  if (seenDuration !== row.durationSeconds) {
    setSeenDuration(row.durationSeconds);
    setTime(row.durationSeconds === null ? "" : formatMmSs(row.durationSeconds));
  }
  // A stopwatch time that did not save shows in the box, ready to save again.
  const [seenUnsaved, setSeenUnsaved] = useState(unsavedDuration);
  if (seenUnsaved !== unsavedDuration) {
    setSeenUnsaved(unsavedDuration);
    if (unsavedDuration !== undefined) setTime(formatMmSs(unsavedDuration));
  }

  const current = { green: row.greenSeconds, yellow: row.yellowSeconds, red: row.redSeconds };

  async function saveTime() {
    const v = time.trim();
    const duration = v === "" ? null : parseMmSs(v);
    if (v !== "" && duration === null) {
      setTimeError(DAY_MESSAGES.duration);
      return;
    }
    setTimeError(undefined);
    setBusy(true);
    await onSave({ ...current, duration });
    setBusy(false);
  }

  async function saveLimits() {
    const g = parseMmSs(limits.green);
    const y = parseMmSs(limits.yellow);
    const r = parseMmSs(limits.red);
    if (g === null || y === null || r === null || g < 1 || r > 3600 || !(g <= y && y <= r)) {
      setLimitsError(DAY_MESSAGES.limits);
      return;
    }
    setLimitsError(undefined);
    setBusy(true);
    if (await onSave({ green: g, yellow: y, red: r, duration: row.durationSeconds })) setEditing(false);
    setBusy(false);
  }

  return (
    <li className={`${cardClass} space-y-3`} data-testid="timer-row">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-h3 font-semibold text-ink">{row.name}</h2>
        <span className="text-small text-ink-soft">{TIMER_KIND_LABELS[row.kind]}</span>
      </div>
      <p className="text-small" data-testid="timer-limits">
        Green {formatMmSs(row.greenSeconds)}, yellow {formatMmSs(row.yellowSeconds)}, red {formatMmSs(row.redSeconds)}
      </p>
      {row.durationSeconds !== null && row.result && (
        <p className="font-semibold" data-testid="timer-result">
          {formatMmSs(row.durationSeconds)}: {RESULT_LABELS[row.result]}
        </p>
      )}
      <button type="button" onClick={onStart} disabled={disabled} className={buttonClasses("primary", "w-full sm:w-auto")}>
        Start
      </button>
      <div>
        <label htmlFor={`${id}-time`} className="block font-semibold text-ink">
          Time (m:ss)
        </label>
        <div className="mt-2 flex gap-2">
          <input
            id={`${id}-time`}
            value={time}
            onChange={(e) => setTime(e.target.value)}
            inputMode="numeric"
            placeholder="6:12"
            aria-invalid={timeError ? true : undefined}
            aria-describedby={timeError ? `${id}-time-error` : undefined}
            className={`${inputBase} ${inputBorder} min-w-0 flex-1`}
          />
          <button type="button" onClick={saveTime} disabled={busy} className={small}>
            Save time
          </button>
        </div>
        <FieldError id={`${id}-time-error`}>{timeError}</FieldError>
      </div>
      {editing ? (
        <fieldset className="space-y-2">
          <legend className="font-semibold text-ink">Limits (m:ss)</legend>
          <div className="grid grid-cols-3 gap-2">
            {(["green", "yellow", "red"] as const).map((k) => (
              <div key={k}>
                <label htmlFor={`${id}-${k}`} className="block text-small font-semibold capitalize">
                  {k}
                </label>
                <input
                  id={`${id}-${k}`}
                  value={limits[k]}
                  onChange={(e) => setLimits((l) => ({ ...l, [k]: e.target.value }))}
                  inputMode="numeric"
                  aria-invalid={limitsError ? true : undefined}
                  aria-describedby={limitsError ? `${id}-limits-error` : undefined}
                  className={`mt-1 ${inputBase} ${inputBorder} px-2`}
                />
              </div>
            ))}
          </div>
          <FieldError id={`${id}-limits-error`}>{limitsError}</FieldError>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={saveLimits} disabled={busy} className={small}>
              Save limits
            </button>
            <button type="button" onClick={() => setEditing(false)} className={small}>
              Cancel
            </button>
          </div>
        </fieldset>
      ) : (
        <button type="button" onClick={() => setEditing(true)} className={small}>
          Change limits
        </button>
      )}
      {note && (
        <p role="status" className={`text-small font-semibold ${note.ok ? "text-loyal-blue" : "text-true-maroon"}`}>
          {note.text}
        </p>
      )}
      {row.added && row.entryId && (
        <form action={removeRow}>
          <input type="hidden" name="entry_id" value={row.entryId} />
          <button type="submit" disabled={removing} className={small}>
            {removing ? "Removing..." : "Remove row"}
            <span className="sr-only"> for {row.name}</span>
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
      <p className="text-small text-ink-soft">For a speaker who is not on the list, such as a Table Topics speaker from the floor.</p>
      <form action={run} className="space-y-3">
        {state.status !== "idle" && <Notice tone={state.status === "ok" ? "ok" : "error"}>{state.message}</Notice>}
        <div>
          <label htmlFor={`${id}-name`} className="block font-semibold text-ink">
            Name
          </label>
          <input id={`${id}-name`} name="name" maxLength={100} autoComplete="off" className={`mt-2 ${inputBase} ${inputBorder}`} aria-invalid={state.fieldErrors.name ? true : undefined} />
          <FieldError id={`${id}-name-error`}>{state.fieldErrors.name}</FieldError>
        </div>
        <div>
          <label htmlFor={`${id}-kind`} className="block font-semibold text-ink">
            Type
          </label>
          <select id={`${id}-kind`} name="kind" defaultValue="table_topics" className={`mt-2 ${inputBase} ${inputBorder} appearance-auto`}>
            {TIMER_KINDS.map((k) => (
              <option key={k} value={k}>
                {TIMER_KIND_LABELS[k]}
              </option>
            ))}
          </select>
        </div>
        <button type="submit" disabled={pending} className={buttonClasses("secondary", "w-full sm:w-auto")}>
          {pending ? "Adding..." : "Add row"}
        </button>
      </form>
    </section>
  );
}
