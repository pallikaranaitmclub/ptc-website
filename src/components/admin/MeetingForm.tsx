"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import type { AdminActionState } from "@/lib/admin/action-state";
import type { AgendaRow, Meeting, MeetingGuest } from "@/lib/admin/types";
import { AGENDA_LIMITS, LEADER_MESSAGE_MAX, MEETING_KINDS } from "@/lib/admin/validate";
import { buttonClasses } from "@/components/ui/Button";
import { FieldError, inputBase, inputBorder } from "@/components/forms/Fields";
import { CountedTextArea } from "./CountedTextArea";
import { Choice, Input, Notice, TextArea, cardClass } from "./ui";
import { useAdminForm } from "./useAdminForm";

type Action = (prev: AdminActionState, fd: FormData) => Promise<AdminActionState>;

export type MeetingFormValues = {
  id: string | null;
  number: number | null;
  title: string;
  theme: string;
  date: string;
  startTime: string;
  endTime: string;
  kind: Meeting["kind"];
  status: Meeting["status"];
  venueOverride: string;
  recap: string;
  agenda: AgendaRow[];
  guests: MeetingGuest[];
};

type Row<T> = T & { key: number };

let nextKey = 1;
const withKey = <T,>(v: T): Row<T> => ({ ...v, key: nextKey++ });

const small = `${inputBase} ${inputBorder}`;

export function MeetingForm({
  values,
  people,
  action,
  guestsNotice,
}: {
  values: MeetingFormValues;
  people: { id: string; fullName: string; isPublic: boolean }[];
  action: Action;
  /** Shown at the top of the chief guests (for example after a leader was added). */
  guestsNotice?: ReactNode;
}) {
  const { state, pending, onSubmit } = useAdminForm(action);
  const [agenda, setAgenda] = useState<Row<AgendaRow>[]>(() =>
    (values.agenda.length > 0 ? values.agenda : [{ time: "", item: "", who: "" }]).map(withKey),
  );
  const [guests, setGuests] = useState<Row<MeetingGuest>[]>(() => values.guests.map(withKey));
  const errorRef = useRef<HTMLDivElement>(null);
  const e = state.fieldErrors;
  const isNew = values.id === null;
  const published = values.status === "published";

  useEffect(() => {
    if (state.status === "error") errorRef.current?.focus();
  }, [state]);

  return (
    <form onSubmit={onSubmit} aria-label={isNew ? "Add a meeting" : "Edit meeting"} className="space-y-8" noValidate>
      <div ref={errorRef} tabIndex={-1}>
        {state.status === "error" && <Notice tone="error">{state.message}</Notice>}
      </div>
      {values.id && <input type="hidden" name="id" value={values.id} />}

      <section aria-labelledby="m-basics" className={`${cardClass} space-y-5`}>
        <h2 id="m-basics" className="text-h3 font-semibold text-loyal-blue">
          The meeting
        </h2>
        <Input id="m-number" name="number" type="number" inputMode="numeric" label="Meeting number" defaultValue={values.number} error={e.number} />
        <Input id="m-date" name="date" type="date" label="Date" defaultValue={values.date} error={e.date} />
        <div className="grid gap-5 sm:grid-cols-2">
          <Input id="m-start" name="start_time" type="time" label="Starts at (India time)" defaultValue={values.startTime} error={e.start_time} />
          <Input id="m-end" name="end_time" type="time" label="Ends at (India time)" defaultValue={values.endTime} error={e.end_time} />
        </div>
        <Input id="m-theme" name="theme" label="Theme" optional defaultValue={values.theme} error={e.theme} hint="Leave empty if it is not announced yet." />
        <Input id="m-title" name="title" label="Title" optional defaultValue={values.title} error={e.title} hint='Leave empty to use "Meeting #" and the number.' />
        <Choice name="kind" legend="Kind of meeting" options={MEETING_KINDS} defaultValue={values.kind} error={e.kind} />
        <Input
          id="m-venue"
          name="venue_override"
          label="Different venue"
          optional
          defaultValue={values.venueOverride}
          error={e.venue_override}
          hint="Only if this meeting is not at our usual venue."
        />
      </section>

      <section aria-labelledby="m-agenda" className={`${cardClass} space-y-4`}>
        <h2 id="m-agenda" className="text-h3 font-semibold text-loyal-blue">
          Agenda
        </h2>
        <p className="text-small text-ink-soft">One row for each part of the meeting. Rows you leave empty are ignored.</p>
        <ol className="space-y-4">
          {agenda.map((row, i) => (
            <li key={row.key}>
              <fieldset className="space-y-3 rounded-button border border-cool-gray p-3">
                <legend className="px-1 font-semibold">Agenda row {i + 1}</legend>
                <div className="grid gap-3 sm:grid-cols-[8rem_1fr_1fr]">
                  <label className="block">
                    <span className="block text-small font-semibold">Time</span>
                    <input name="agenda_time" maxLength={AGENDA_LIMITS.time} defaultValue={row.time} placeholder="e.g. 4:00 PM" className={`mt-1 ${small}`} />
                  </label>
                  <label className="block">
                    <span className="block text-small font-semibold">Segment</span>
                    <input name="agenda_item" maxLength={AGENDA_LIMITS.item} defaultValue={row.item} placeholder="e.g. Table Topics" className={`mt-1 ${small}`} />
                  </label>
                  <label className="block">
                    <span className="block text-small font-semibold">Who</span>
                    <input name="agenda_who" maxLength={AGENDA_LIMITS.who} defaultValue={row.who} placeholder="e.g. TM Priya or Timer" className={`mt-1 ${small}`} />
                  </label>
                </div>
                <button
                  type="button"
                  onClick={() => setAgenda((list) => list.filter((r) => r.key !== row.key))}
                  className="min-h-11 font-semibold text-true-maroon underline underline-offset-4"
                >
                  Remove row {i + 1}
                </button>
              </fieldset>
            </li>
          ))}
        </ol>
        <FieldError id="agenda-error">{e.agenda}</FieldError>
        <button
          type="button"
          disabled={agenda.length >= AGENDA_LIMITS.rows}
          onClick={() => setAgenda((list) => (list.length >= AGENDA_LIMITS.rows ? list : [...list, withKey({ time: "", item: "", who: "" })]))}
          className={buttonClasses("secondary")}
        >
          Add an agenda row
        </button>
      </section>

      <section id="guests" aria-labelledby="m-guests" className={`${cardClass} scroll-mt-24 space-y-4`}>
        <h2 id="m-guests" className="text-h3 font-semibold text-loyal-blue">
          Chief guests
        </h2>
        {guestsNotice}
        <p className="text-small text-ink-soft">
          Choose from the People list. Leaders such as the District Director, the Program Quality Director, club mentors and chief guests
          can each send a short message.
        </p>
        <p className="border-l-4 border-true-maroon pl-3 text-small font-semibold text-ink" data-testid="guests-consent-note">
          A guest&apos;s name, message and photo show on the website only when &quot;Show this person on the website&quot; is on for them
          in People. Their photo also needs &quot;Show their photo&quot;.
        </p>
        {people.length === 0 && <p>Add people on the People page first.</p>}
        <ol className="space-y-4">
          {guests.map((g, i) => (
            <li key={g.key}>
              <fieldset className="space-y-3 rounded-button border border-cool-gray p-3">
                <legend className="px-1 font-semibold">Chief guest {i + 1}</legend>
                <label className="block">
                  <span className="block text-small font-semibold">Person</span>
                  <select name="guest_person" defaultValue={g.personId} className={`mt-1 ${small} appearance-auto`}>
                    <option value="">Choose a person</option>
                    {people.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.fullName}
                        {p.isPublic ? "" : " (not shown on the website)"}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="block">
                  <span className="block text-small font-semibold">Role</span>
                  <input name="guest_role" defaultValue={g.roleLabel} placeholder="e.g. Chief Guest" className={`mt-1 ${small}`} />
                </label>
                <CountedTextArea
                  id={`m-guest-message-${g.key}`}
                  name="guest_message"
                  label="Their message"
                  optional
                  max={LEADER_MESSAGE_MAX}
                  defaultValue={g.message}
                  hint="Plain text, line breaks kept. Shows under Messages from our leaders on this meeting's page, and on the 100th Milestone Meeting page for that meeting."
                />
                <button
                  type="button"
                  onClick={() => setGuests((list) => list.filter((r) => r.key !== g.key))}
                  className="min-h-11 font-semibold text-true-maroon underline underline-offset-4"
                >
                  Remove chief guest {i + 1}
                </button>
              </fieldset>
            </li>
          ))}
        </ol>
        <FieldError id="guests-error">{e.guests}</FieldError>
        {people.length > 0 && (
          <button type="button" onClick={() => setGuests((list) => [...list, withKey({ personId: "", roleLabel: "Chief Guest", message: null })])} className={buttonClasses("secondary")}>
            Add a chief guest
          </button>
        )}
      </section>

      <section aria-labelledby="m-recap" className={`${cardClass} space-y-4`}>
        <h2 id="m-recap" className="text-h3 font-semibold text-loyal-blue">
          After the meeting
        </h2>
        <TextArea id="m-recap-text" name="recap" label="Recap" optional defaultValue={values.recap} error={e.recap} hint="A short note on how the meeting went. Plain text." />
      </section>

      <div className="flex flex-col gap-3 sm:flex-row">
        <button type="submit" name="intent" value="publish" disabled={pending} className={buttonClasses("primary")}>
          {pending ? "Saving..." : published ? "Save changes" : "Publish"}
        </button>
        <button type="submit" name="intent" value="draft" disabled={pending} className={buttonClasses("secondary")}>
          {published ? "Unpublish (move to draft)" : "Save as draft"}
        </button>
      </div>
      <p className="text-small text-ink-soft">
        {published ? "This meeting is on the website. Changes show there at once." : "Publish puts the meeting on the website. A draft is seen only by admins."}
      </p>
    </form>
  );
}
