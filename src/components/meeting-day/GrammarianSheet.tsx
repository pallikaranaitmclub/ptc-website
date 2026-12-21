"use client";

import { useActionState, useId, useRef, useState } from "react";
import { Notice, cardClass } from "@/components/admin/ui";
import { useAdminForm } from "@/components/admin/useAdminForm";
import { FieldError, inputBase, inputBorder } from "@/components/forms/Fields";
import { CopyButton } from "@/components/room/CopyButton";
import { buttonClasses } from "@/components/ui/Button";
import { IDLE, type AdminActionState } from "@/lib/admin/action-state";
import { GRAMMAR_LIMITS, grammarWhatsappText } from "@/lib/meeting-day/grammar";
import { DAY_MESSAGES } from "@/lib/meeting-day/messages";
import type { GrammarRow, GrammarWord } from "@/lib/meeting-day/types";

/**
 * The Grammarian's screen: the word of the day (word, meaning, example), one
 * card per speaker with a big + for each time they use the word and two notes
 * (good use, to improve), and the report as WhatsApp text. A tap on + or
 * minus is sent as one tap (never a total), so two phones on the same sheet
 * never undo each other; notes save with Save notes. A save that does not
 * reach the server says so and keeps what is on screen.
 */

type FormAction = (state: AdminActionState, fd: FormData) => Promise<AdminActionState>;
type Entry = { wordUses: number; goodUse: string; toImprove: string };
type Bump = (rowKey: string, delta: 1 | -1) => Promise<{ ok: true; wordUses: number } | { ok: false; message: string }>;
type Save = (input: { rowKey: string; goodUse: string; toImprove: string }) => Promise<{ ok: true } | { ok: false; message: string }>;

export function GrammarianSheet({
  meetingNumber,
  word,
  rows,
  saveWord,
  bump,
  save,
  add,
  remove,
}: {
  meetingNumber: number;
  word: GrammarWord | null;
  rows: GrammarRow[];
  saveWord: FormAction;
  bump: Bump;
  save: Save;
  add: FormAction;
  remove: FormAction;
}) {
  const [entries, setEntries] = useState<Record<string, Entry>>({});
  const view = rows.map((r) => {
    const e = entries[r.rowKey];
    return e ? { ...r, wordUses: e.wordUses, goodUse: e.goodUse.trim() || null, toImprove: e.toImprove.trim() || null } : r;
  });
  const report = grammarWhatsappText(meetingNumber, word, view);
  return (
    <div className="space-y-6">
      <WordCard word={word} saveWord={saveWord} />
      {view.length === 0 ? (
        <Notice tone="info">No roles are booked yet. Add a speaker below.</Notice>
      ) : (
        <ol className="space-y-4">
          {rows.map((r) => (
            <GrammarRowCard key={r.rowKey} row={r} bump={bump} save={save} onChange={(e) => setEntries((s) => ({ ...s, [r.rowKey]: e }))} remove={remove} />
          ))}
        </ol>
      )}
      <AddRow add={add} />
      <section aria-labelledby="grammar-report" className={`${cardClass} space-y-3`}>
        <h2 id="grammar-report" className="text-h3 font-semibold text-loyal-blue">
          Report
        </h2>
        <p className="rounded-card bg-fair-gray p-3 text-small whitespace-pre-line" data-testid="grammar-report-text">
          {report}
        </p>
        <CopyButton text={report} label="Copy for WhatsApp" />
      </section>
    </div>
  );
}

function WordCard({ word, saveWord }: { word: GrammarWord | null; saveWord: FormAction }) {
  // onSubmit keeps what was typed when the server says no (a plain form action resets the fields).
  const { state, pending, onSubmit } = useAdminForm(saveWord);
  const id = useId();
  return (
    <section aria-labelledby={`${id}-title`} className={`${cardClass} space-y-3`} data-testid="word-card">
      <h2 id={`${id}-title`} className="text-h3 font-semibold text-loyal-blue">
        Word of the day
      </h2>
      {word?.fromBooking && <p className="text-small text-ink-soft">From the Grammarian&apos;s booking. Add the meaning and an example, then save.</p>}
      <form onSubmit={onSubmit} className="space-y-3">
        {state.status !== "idle" && <Notice tone={state.status === "ok" ? "ok" : "error"}>{state.message}</Notice>}
        <WordField id={`${id}-word`} name="word" label="Word" max={GRAMMAR_LIMITS.word} defaultValue={word?.word ?? ""} error={state.fieldErrors.word} />
        <WordField id={`${id}-meaning`} name="meaning" label="Meaning" optional max={GRAMMAR_LIMITS.meaning} defaultValue={word?.meaning ?? ""} error={state.fieldErrors.meaning} />
        <WordField id={`${id}-example`} name="example" label="Example sentence" optional max={GRAMMAR_LIMITS.example} defaultValue={word?.example ?? ""} error={state.fieldErrors.example} />
        <button type="submit" disabled={pending} className={buttonClasses("primary", "w-full sm:w-auto")}>
          {pending ? "Saving..." : "Save word"}
        </button>
      </form>
    </section>
  );
}

function WordField({ id, name, label, max, defaultValue, error, optional }: { id: string; name: string; label: string; max: number; defaultValue: string; error?: string; optional?: boolean }) {
  return (
    <div>
      <label htmlFor={id} className="block font-semibold text-ink">
        {label}
        {optional && <span className="font-normal text-ink-soft"> (optional)</span>}
      </label>
      <input
        id={id}
        name={name}
        maxLength={max}
        defaultValue={defaultValue}
        autoComplete="off"
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-error` : undefined}
        className={`mt-2 ${inputBase} ${inputBorder}`}
      />
      <FieldError id={`${id}-error`}>{error}</FieldError>
    </div>
  );
}

function GrammarRowCard({ row, bump, save, onChange, remove }: { row: GrammarRow; bump: Bump; save: Save; onChange: (e: Entry) => void; remove: FormAction }) {
  const id = useId();
  const [uses, setUses] = useState(row.wordUses);
  const [goodUse, setGoodUse] = useState(row.goodUse ?? "");
  const [toImprove, setToImprove] = useState(row.toImprove ?? "");
  const [savedNotes, setSavedNotes] = useState({ goodUse: row.goodUse ?? "", toImprove: row.toImprove ?? "" });
  const [status, setStatus] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  const [removeState, removeRow, removing] = useActionState(remove, IDLE);
  // Taps go one after another, in order, so quick taps all count.
  const queue = useRef<Promise<void>>(Promise.resolve());
  const unsaved = goodUse !== savedNotes.goodUse || toImprove !== savedNotes.toImprove;

  function tap(delta: 1 | -1) {
    queue.current = queue.current.then(async () => {
      const r = await bump(row.rowKey, delta).catch(() => ({ ok: false as const, message: DAY_MESSAGES.notSaved }));
      if (r.ok) {
        setUses(r.wordUses);
        onChange({ wordUses: r.wordUses, ...savedNotes });
        setStatus(null);
      } else {
        setStatus({ tone: "error", text: r.message || DAY_MESSAGES.notSaved });
      }
    });
  }

  async function saveNotes() {
    const notes = { goodUse, toImprove };
    const r = await save({ rowKey: row.rowKey, ...notes }).catch(() => ({ ok: false as const, message: DAY_MESSAGES.notSaved }));
    if (r.ok) {
      setSavedNotes(notes);
      onChange({ wordUses: uses, ...notes });
      setStatus({ tone: "ok", text: DAY_MESSAGES.saved });
    } else {
      setStatus({ tone: "error", text: r.message || DAY_MESSAGES.notSaved });
    }
  }

  return (
    <li className={`${cardClass} space-y-3`} data-testid="grammar-row">
      <h2 className="text-h3 font-semibold text-ink">{row.name}</h2>
      {status && (
        <p role={status.tone === "error" ? "alert" : "status"} className={`text-small font-semibold ${status.tone === "error" ? "text-true-maroon" : "text-ink-soft"}`}>
          {status.text}
        </p>
      )}
      <div className="flex items-stretch gap-1">
        <button
          type="button"
          onClick={() => tap(1)}
          disabled={uses >= GRAMMAR_LIMITS.usesMax}
          className="flex min-h-14 flex-1 items-center justify-between gap-2 rounded-button bg-loyal-blue px-3 py-2 text-left font-heading font-semibold text-white active:translate-y-px disabled:opacity-40"
        >
          <span>
            + Used the word<span className="sr-only"> for {row.name}</span>
          </span>
          <span className="tabular-nums">{uses}</span>
        </button>
        <button
          type="button"
          onClick={() => tap(-1)}
          disabled={uses === 0}
          aria-label={`Take one use of the word off for ${row.name}`}
          className="min-h-11 min-w-11 rounded-button border border-ink-soft bg-white px-2 text-ink disabled:opacity-40"
        >
          &minus;
        </button>
      </div>
      <p className="sr-only" aria-live="polite" data-testid="word-uses">
        {uses === 1 ? "Used 1 time" : `Used ${uses} times`}
      </p>
      <Note id={`${id}-good`} label="Good use of language" value={goodUse} onChange={setGoodUse} />
      <Note id={`${id}-improve`} label="To improve" value={toImprove} onChange={setToImprove} />
      {unsaved && <p className="text-small font-semibold text-ink-soft">Notes not saved yet.</p>}
      <div className="flex flex-wrap gap-3">
        <button type="button" onClick={saveNotes} className={buttonClasses("secondary", "min-h-11 px-4 py-2 text-small")}>
          Save notes<span className="sr-only"> for {row.name}</span>
        </button>
        {row.added && row.entryId && (
          <form action={removeRow}>
            <input type="hidden" name="entry_id" value={row.entryId} />
            <button type="submit" disabled={removing} className={buttonClasses("secondary", "min-h-11 px-4 py-2 text-small")}>
              {removing ? "Removing..." : "Remove row"}
              <span className="sr-only"> for {row.name}</span>
            </button>
            {removeState.status === "error" && <p className="mt-1 text-small font-semibold text-true-maroon">{removeState.message}</p>}
          </form>
        )}
      </div>
    </li>
  );
}

function Note({ id, label, value, onChange }: { id: string; label: string; value: string; onChange: (v: string) => void }) {
  const tooLong = [...value.trim()].length > GRAMMAR_LIMITS.note;
  return (
    <div>
      <label htmlFor={id} className="block font-semibold text-ink">
        {label} <span className="font-normal text-ink-soft">(optional)</span>
      </label>
      <textarea
        id={id}
        rows={2}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        aria-invalid={tooLong ? true : undefined}
        aria-describedby={tooLong ? `${id}-error` : undefined}
        className={`mt-2 ${inputBase} ${inputBorder} h-auto py-3 leading-normal`}
      />
      <FieldError id={`${id}-error`}>{tooLong ? DAY_MESSAGES.note : undefined}</FieldError>
    </div>
  );
}

function AddRow({ add }: { add: FormAction }) {
  const [state, run, pending] = useActionState(add, IDLE);
  const id = useId();
  return (
    <section aria-labelledby={`${id}-title`} className={`${cardClass} space-y-3`}>
      <h2 id={`${id}-title`} className="text-h3 font-semibold text-loyal-blue">
        Add a speaker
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
          {pending ? "Adding..." : "Add speaker"}
        </button>
      </form>
    </section>
  );
}
