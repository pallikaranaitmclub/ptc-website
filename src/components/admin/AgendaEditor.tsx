"use client";

import Link from "next/link";
import { useState } from "react";
import { FieldError, inputBase, inputBorder } from "@/components/forms/Fields";
import { buttonClasses } from "@/components/ui/Button";
import type { AdminActionState } from "@/lib/admin/action-state";
import {
  AGENDA_LIMITS,
  agendaTimeText,
  buildAgenda,
  effectiveSegments,
  evaluatorSlots,
  segmentTimes,
  speakerSlots,
  templateSegment,
  type AgendaPlan,
  type AgendaSlot,
  type Pairing,
  type PlanSegment,
} from "@/lib/roles/agenda";
import { Notice, cardClass, linkClass } from "./ui";
import { useAdminForm } from "./useAdminForm";

type Action = (prev: AdminActionState, fd: FormData) => Promise<AdminActionState>;

const smallButton = buttonClasses("secondary", "min-h-11 px-3 py-2 text-small");
const segTitle = (s: PlanSegment) => (s.key === "custom" ? s.title : templateSegment(s.key).title);
const minutesOk = (n: number) => Number.isInteger(n) && n >= AGENDA_LIMITS.minutesMin && n <= AGENDA_LIMITS.minutesMax;

/**
 * The agenda editor on a meeting's admin screen: change a segment's minutes,
 * move it, hide or show it, add or remove a custom segment, and choose each
 * speaker's evaluator. Times update as you type; nothing reaches the website
 * until "Save agenda". "Reset to template" drops every change.
 */
export function AgendaEditor({
  meetingId,
  meetingNumber,
  published,
  startsAt,
  theme,
  slots,
  plan,
  action,
}: {
  meetingId: string;
  meetingNumber: number;
  published: boolean;
  startsAt: string;
  theme: string | null;
  slots: AgendaSlot[];
  plan: AgendaPlan | null;
  action: Action;
}) {
  const [segments, setSegments] = useState<PlanSegment[]>(() => effectiveSegments(plan));
  const [pairings, setPairings] = useState<Pairing[]>(() => plan?.pairings ?? []);
  const [draft, setDraft] = useState({ title: "", who: "", minutes: "5" });
  const [draftError, setDraftError] = useState<string | null>(null);
  const { state, pending, onSubmit } = useAdminForm(action);

  const current: AgendaPlan = { segments, pairings };
  const agenda = buildAgenda({ startsAt, theme, slots, plan: current });
  const invalid = segments.some((s) => !minutesOk(s.minutes) || (s.key === "custom" && (s.title.trim() === "" || [...s.title].length > AGENDA_LIMITS.title)));

  // Clock times of each row, in the editor's order (hidden rows take no time).
  const times = segmentTimes(startsAt, segments, slots);

  const update = (i: number, patch: Partial<PlanSegment>) => setSegments((list) => list.map((s, j) => (j === i ? ({ ...s, ...patch } as PlanSegment) : s)));
  const move = (i: number, by: -1 | 1) =>
    setSegments((list) => {
      const next = [...list];
      const [s] = next.splice(i, 1);
      next.splice(i + by, 0, s);
      return next;
    });

  function addCustom() {
    const title = draft.title.replace(/\s+/g, " ").trim();
    const minutes = Number(draft.minutes);
    if (title === "" || [...title].length > AGENDA_LIMITS.title) return setDraftError(`Write a title of up to ${AGENDA_LIMITS.title} characters.`);
    if (!minutesOk(minutes)) return setDraftError("Enter minutes from 1 to 120.");
    if ([...draft.who.trim()].length > AGENDA_LIMITS.who) return setDraftError(`Keep "Who" to ${AGENDA_LIMITS.who} characters.`);
    if (segments.length >= AGENDA_LIMITS.segments) return setDraftError(`An agenda has at most ${AGENDA_LIMITS.segments} segments.`);
    setSegments((list) => [...list, { key: "custom", title, who: draft.who.replace(/\s+/g, " ").trim() || null, minutes, hidden: false }]);
    setDraft({ title: "", who: "", minutes: "5" });
    setDraftError(null);
  }

  const bookedSpeakers = speakerSlots(slots).filter((s) => s.booked);
  const bookedEvaluators = evaluatorSlots(slots).filter((s) => s.booked);
  const evaluatorOf = (speakerId: string) => pairings.find((p) => p.speaker === speakerId)?.evaluator ?? "";
  function pair(speakerId: string, evaluatorId: string) {
    setPairings((list) => {
      const rest = list.filter((p) => p.speaker !== speakerId && p.evaluator !== evaluatorId);
      return evaluatorId === "" ? rest : [...rest, { speaker: speakerId, evaluator: evaluatorId }];
    });
  }

  return (
    <section id="agenda" aria-labelledby="agenda-editor-title" className="space-y-4 border-t border-cool-gray pt-8" data-testid="agenda-editor">
      <h2 id="agenda-editor-title" className="text-h2 font-semibold text-loyal-blue">
        Agenda
      </h2>
      <p className="text-small text-ink-soft">
        Built from the club&rsquo;s agenda template and the roles booked above, so it changes as members book. Times are India time from the
        meeting&rsquo;s start. The Educational / Keynote segment shows only when one of its roles is booked. Change minutes, order or what shows,
        then tap Save agenda.
      </p>
      {published && (
        <p>
          <Link href={`/meetings/${meetingNumber}/agenda`} className={linkClass}>
            See the agenda on the website
          </Link>
        </p>
      )}
      {state.status === "error" && <Notice tone="error">{state.message}</Notice>}
      {state.status === "ok" && <Notice tone="ok">{state.message}</Notice>}

      <ol className={`${cardClass} divide-y divide-cool-gray py-0 sm:py-0`} aria-label="Agenda segments">
        {segments.map((s, i) => {
          const title = segTitle(s);
          const t = times[i];
          return (
            <li key={s.key === "custom" ? `custom-${i}` : s.key} className="space-y-3 py-4" data-testid="agenda-segment" data-key={s.key}>
              <div className="flex flex-col gap-1 sm:flex-row sm:items-baseline sm:justify-between sm:gap-4">
                <p className="font-semibold break-words">
                  {title}
                  {s.key === "custom" && <span className="font-normal text-ink-soft"> (added)</span>}
                </p>
                <p className="text-small text-ink-soft" data-testid="agenda-segment-time">
                  {t ? agendaTimeText(t) : s.hidden ? "Hidden" : s.key === "educational" ? "Not shown: no Educational Speaker or Keynote booked" : "Not shown"}
                </p>
              </div>
              {s.key === "custom" && (
                <div className="grid gap-3 sm:grid-cols-2">
                  <label className="block font-semibold">
                    Title<span className="sr-only"> of segment {i + 1}</span>
                    <input value={s.title} maxLength={AGENDA_LIMITS.title} onChange={(e) => update(i, { title: e.target.value })} className={`mt-2 ${inputBase} ${inputBorder}`} />
                  </label>
                  <label className="block font-semibold">
                    Who<span className="sr-only"> for {title}</span> <span className="font-normal text-ink-soft">(optional, public)</span>
                    <input value={s.who ?? ""} maxLength={AGENDA_LIMITS.who} onChange={(e) => update(i, { who: e.target.value || null })} className={`mt-2 ${inputBase} ${inputBorder}`} />
                  </label>
                </div>
              )}
              <div className="flex flex-wrap items-end gap-3">
                <label className="block w-28 font-semibold">
                  Minutes<span className="sr-only"> for {title}</span>
                  <input
                    type="number"
                    inputMode="numeric"
                    min={AGENDA_LIMITS.minutesMin}
                    max={AGENDA_LIMITS.minutesMax}
                    value={Number.isNaN(s.minutes) ? "" : s.minutes}
                    onChange={(e) => update(i, { minutes: e.target.value === "" ? NaN : Number(e.target.value) })}
                    aria-invalid={minutesOk(s.minutes) ? undefined : true}
                    className={`mt-2 ${inputBase} ${inputBorder}`}
                  />
                </label>
                <label className="inline-flex min-h-11 items-center gap-2 font-semibold">
                  <input type="checkbox" checked={!s.hidden} onChange={(e) => update(i, { hidden: !e.target.checked })} className="size-5" />
                  Show<span className="sr-only"> {title}</span>
                </label>
                <button type="button" onClick={() => move(i, -1)} disabled={i === 0} className={smallButton}>
                  Up<span className="sr-only">: move {title} up</span>
                </button>
                <button type="button" onClick={() => move(i, 1)} disabled={i === segments.length - 1} className={smallButton}>
                  Down<span className="sr-only">: move {title} down</span>
                </button>
                {s.key === "custom" && (
                  <button type="button" onClick={() => setSegments((list) => list.filter((_, j) => j !== i))} className={smallButton}>
                    Remove<span className="sr-only"> {title}</span>
                  </button>
                )}
              </div>
              {!minutesOk(s.minutes) && <FieldError id={`agenda-minutes-${i}`}>Enter minutes from 1 to 120.</FieldError>}
            </li>
          );
        })}
      </ol>

      <fieldset className={`${cardClass} space-y-3`}>
        <legend className="px-1 font-heading font-semibold text-loyal-blue">Add a segment</legend>
        <div className="grid gap-3 sm:grid-cols-[1fr_1fr_7rem]">
          <label className="block font-semibold">
            Segment title
            <input value={draft.title} onChange={(e) => setDraft({ ...draft, title: e.target.value })} maxLength={AGENDA_LIMITS.title} className={`mt-2 ${inputBase} ${inputBorder}`} />
          </label>
          <label className="block font-semibold">
            Who <span className="font-normal text-ink-soft">(optional, shown on the public agenda: use a name only if that person agreed)</span>
            <input value={draft.who} onChange={(e) => setDraft({ ...draft, who: e.target.value })} maxLength={AGENDA_LIMITS.who} className={`mt-2 ${inputBase} ${inputBorder}`} />
          </label>
          <label className="block font-semibold">
            Minutes
            <input type="number" inputMode="numeric" min={1} max={120} value={draft.minutes} onChange={(e) => setDraft({ ...draft, minutes: e.target.value })} className={`mt-2 ${inputBase} ${inputBorder}`} />
          </label>
        </div>
        {draftError && <FieldError id="agenda-draft-error">{draftError}</FieldError>}
        <button type="button" onClick={addCustom} className={buttonClasses("secondary", "w-full sm:w-auto")}>
          Add segment
        </button>
        <p className="text-small text-ink-soft">It is added at the end. Move it with Up and Down, then save.</p>
      </fieldset>

      <div className={`${cardClass} space-y-3`} data-testid="agenda-pairings">
        <h3 className="font-heading text-h3 font-semibold text-loyal-blue">Speakers and evaluators</h3>
        {bookedSpeakers.length === 0 ? (
          <p className="text-ink-soft">No speaker is booked yet.</p>
        ) : (
          <>
            <p className="text-small text-ink-soft">
              By order, the first speaker (Prepared Speakers, then Ice Breakers) gets Evaluator 1, the next Evaluator 2, and so on. Choose an
              evaluator to change that.
            </p>
            {bookedSpeakers.map((s) => {
              const paired = agenda.speeches.find((x) => x.speakerSlotId === s.id);
              return (
                <label key={s.id} className="block font-semibold">
                  Evaluator for {s.name ?? "Member"} ({s.roleName})
                  <select value={evaluatorOf(s.id)} onChange={(e) => pair(s.id, e.target.value)} className={`mt-2 ${inputBase} ${inputBorder} appearance-auto`}>
                    <option value="">By order{paired && !evaluatorOf(s.id) ? `: ${paired.evaluatorRole ? `${paired.evaluatorRole}, ${paired.evaluator}` : "Open"}` : ""}</option>
                    {bookedEvaluators.map((e) => (
                      <option key={e.id} value={e.id}>
                        {e.roleName}, {e.name ?? "Member"}
                      </option>
                    ))}
                  </select>
                </label>
              );
            })}
          </>
        )}
      </div>

      <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap">
        <form onSubmit={onSubmit} aria-label="Save agenda" noValidate>
          <input type="hidden" name="meeting_id" value={meetingId} />
          <input type="hidden" name="plan" value={JSON.stringify(current)} />
          <button type="submit" name="intent" value="save" disabled={pending || invalid} className={buttonClasses("primary", "w-full sm:w-auto")}>
            {pending ? "Saving..." : "Save agenda"}
          </button>
        </form>
        <form onSubmit={onSubmit} aria-label="Reset to template" noValidate>
          <input type="hidden" name="meeting_id" value={meetingId} />
          <button
            type="submit"
            name="intent"
            value="reset"
            disabled={pending}
            onClick={() => {
              setSegments(effectiveSegments(null));
              setPairings([]);
            }}
            className={buttonClasses("secondary", "w-full sm:w-auto")}
          >
            Reset to template
          </button>
        </form>
      </div>
    </section>
  );
}

/**
 * Copies a ready-made text (built on the server from the saved agenda). The
 * text also shows in a box, for a browser that does not allow copying.
 */
export function CopyText({ id, label, hint, text }: { id: string; label: string; hint: string; text: string }) {
  const [copied, setCopied] = useState<"idle" | "ok" | "failed">("idle");
  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setCopied("ok");
    } catch {
      setCopied("failed");
    }
  }
  return (
    <div className="space-y-2" data-testid={id}>
      <button type="button" onClick={copy} className={buttonClasses("secondary", "w-full sm:w-auto")}>
        {label}
      </button>
      <p className="text-small text-ink-soft">{hint}</p>
      <p role="status" className="text-small font-semibold">
        {copied === "ok" ? "Copied. Paste it where you need it." : copied === "failed" ? "Copying is blocked here. Select the text below and copy it." : ""}
      </p>
      <details>
        <summary className="inline-flex min-h-11 cursor-pointer items-center font-semibold text-loyal-blue">
          Show the text<span className="sr-only"> ({label})</span>
        </summary>
        <textarea readOnly value={text} rows={12} aria-label={`${label}: the text`} className={`mt-2 ${inputBase} ${inputBorder} h-auto py-3 font-body text-small leading-normal`} />
      </details>
    </div>
  );
}
