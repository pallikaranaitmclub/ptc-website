"use client";

import { useActionState, useEffect, useRef, type ReactNode } from "react";
import { IDLE, type AdminActionState } from "@/lib/admin/action-state";
import type { AdminAward, AdminFaq, AdminMilestone, AdminOfficer, AdminTestimonial } from "@/lib/admin/types";
import { AWARD_CATEGORIES, AWARD_TITLES, MILESTONE_BODY_MAX, MILESTONE_KINDS, OFFICER_NOTE_MAX, QUOTE_MAX, ROLE_LABEL_MAX, BYLINE_MAX } from "@/lib/admin/validate";
import { RESOURCE_CATEGORIES, type AdminResource } from "@/lib/resources/resources";
import { OFFICER_ROLES } from "@/lib/content/officer-roles";
import { buttonClasses } from "@/components/ui/Button";
import { CountedTextArea } from "./CountedTextArea";
import { Choice, Input, Notice, Select, Switch, TextArea, cardClass } from "./ui";
import { useAdminForm } from "./useAdminForm";

type Action = (prev: AdminActionState, fd: FormData) => Promise<AdminActionState>;

/** People for a picker; those not shown on the website are marked. */
export type PersonOption = { id: string; fullName: string; isPublic: boolean };

const personOptions = (people: PersonOption[]) =>
  people.map((p) => ({ value: p.id, label: p.isPublic ? p.fullName : `${p.fullName} (not shown on the website)` }));

/** The frame every club form shares: the error notice (focused on error), the fields, one submit button. */
function FormFrame({
  label,
  action,
  submit,
  children,
}: {
  label: string;
  action: Action;
  submit: string;
  children: (errors: Record<string, string>) => ReactNode;
}) {
  const { state, pending, onSubmit } = useAdminForm(action);
  const errorRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (state.status === "error") errorRef.current?.focus();
  }, [state]);
  return (
    <form onSubmit={onSubmit} aria-label={label} className="space-y-6" noValidate>
      <div ref={errorRef} tabIndex={-1}>
        {state.status === "error" && <Notice tone="error">{state.message}</Notice>}
      </div>
      {children(state.fieldErrors)}
      <button type="submit" disabled={pending} className={buttonClasses("primary", "w-full sm:w-auto")}>
        {pending ? "Saving..." : submit}
      </button>
    </form>
  );
}

const PUBLISHED_EXPLAIN = "When this is on, it shows on the website. Turn it off to keep it as a draft only admins see.";

export function AwardForm({
  award,
  people,
  action,
  meeting,
}: {
  award: AdminAward | null;
  people: PersonOption[];
  action: Action;
  /** On a meeting's screen: the award belongs to this meeting and takes its date. */
  meeting?: { number: number };
}) {
  return (
    <FormFrame label={award ? "Edit award" : "Add an award"} action={action} submit={award ? "Save changes" : "Add this award"}>
      {(e) => (
        <>
          {award && <input type="hidden" name="id" value={award.id} />}
          {meeting && (
            <>
              <input type="hidden" name="meeting_number" value={meeting.number} />
              <input type="hidden" name="awarded_on" value="" />
              <input type="hidden" name="from" value="meeting" />
            </>
          )}
          <div className={`${cardClass} space-y-5`}>
            <Choice
              name="category"
              legend="Kind of award"
              options={AWARD_CATEGORIES}
              defaultValue={award?.category ?? "meeting_award"}
              error={e.category}
            />
            <div>
              <Input
                id="award-title"
                name="title"
                label="Award"
                defaultValue={award?.title}
                error={e.title}
                hint='For example "Best Speaker". Start typing to see the usual names.'
                autoComplete="off"
                list="award-titles"
              />
              <datalist id="award-titles">
                {AWARD_TITLES.map((t) => (
                  <option key={t} value={t} />
                ))}
              </datalist>
            </div>
            <Select
              id="award-person"
              name="person_id"
              label="Who won it"
              options={personOptions(people)}
              defaultValue={award?.personId}
              placeholder="Choose a person"
              error={e.person_id}
              hint='From the People list. A name shows on the website only if "Show this person on the website" is on for them.'
            />
            {!meeting && (
              <>
                <Input
                  id="award-meeting"
                  name="meeting_number"
                  type="number"
                  inputMode="numeric"
                  label="Meeting number"
                  optional
                  defaultValue={award?.meetingNumber}
                  error={e.meeting_number}
                  hint="If it was won at a meeting. The date then comes from the meeting when you leave the date empty."
                />
                <Input
                  id="award-date"
                  name="awarded_on"
                  type="date"
                  label="Date"
                  optional
                  defaultValue={award?.awardedOn}
                  error={e.awarded_on}
                  hint="Needed when there is no meeting number."
                />
              </>
            )}
            <Switch id="award-published" name="published" label="Show on the website" explanation={PUBLISHED_EXPLAIN} defaultChecked={award?.published ?? true} />
          </div>
        </>
      )}
    </FormFrame>
  );
}

export function MilestoneForm({ milestone, action }: { milestone: AdminMilestone | null; action: Action }) {
  return (
    <FormFrame label={milestone ? "Edit milestone" : "Add a milestone"} action={action} submit={milestone ? "Save changes" : "Add this milestone"}>
      {(e) => (
        <>
          {milestone && <input type="hidden" name="id" value={milestone.id} />}
          <div className={`${cardClass} space-y-5`}>
            <Input id="ms-date" name="happened_on" type="date" label="Date" defaultValue={milestone?.happenedOn} error={e.happened_on} />
            <Input id="ms-title" name="title" label="Title" defaultValue={milestone?.title} error={e.title} hint='For example "Club Evaluation contest".' />
            <TextArea
              id="ms-body"
              name="body"
              label="What happened"
              optional
              defaultValue={milestone?.body}
              error={e.body}
              rows={4}
              hint={`A sentence or two, up to ${MILESTONE_BODY_MAX} characters. Plain text.`}
            />
            <Select id="ms-kind" name="kind" label="Kind of milestone" options={MILESTONE_KINDS} defaultValue={milestone?.kind ?? "other"} error={e.kind} />
            <Input
              id="ms-meeting"
              name="meeting_number"
              type="number"
              inputMode="numeric"
              label="Meeting number"
              optional
              defaultValue={milestone?.meetingNumber}
              error={e.meeting_number}
              hint="If it happened at a meeting, the journey links to that meeting's page."
            />
            <Switch id="ms-published" name="published" label="Show on the website" explanation={PUBLISHED_EXPLAIN} defaultChecked={milestone?.published ?? true} />
          </div>
        </>
      )}
    </FormFrame>
  );
}

export function FaqForm({ faq, action }: { faq: AdminFaq | null; action: Action }) {
  return (
    <FormFrame label={faq ? "Edit question" : "Add a question"} action={action} submit={faq ? "Save changes" : "Add this question"}>
      {(e) => (
        <>
          {faq && <input type="hidden" name="id" value={faq.id} />}
          <div className={`${cardClass} space-y-5`}>
            <Input id="faq-question" name="question" label="Question" defaultValue={faq?.question} error={e.question} hint="As a guest would ask it." />
            <TextArea id="faq-answer" name="answer" label="Answer" defaultValue={faq?.answer} error={e.answer} rows={5} hint="Short and plain. Only facts the club has agreed." />
            <Switch id="faq-published" name="published" label="Show on the website" explanation={PUBLISHED_EXPLAIN} defaultChecked={faq?.published ?? true} />
          </div>
        </>
      )}
    </FormFrame>
  );
}

export function ResourceForm({ resource, action }: { resource: AdminResource | null; action: Action }) {
  return (
    <FormFrame label={resource ? "Edit resource" : "Add a resource"} action={action} submit={resource ? "Save changes" : "Add this resource"}>
      {(e) => (
        <>
          {resource && <input type="hidden" name="id" value={resource.id} />}
          <div className={`${cardClass} space-y-5`}>
            <Input id="resource-title" name="title" label="Title" defaultValue={resource?.title} error={e.title} hint="What it helps with, in a few words." />
            <Input
              id="resource-url"
              name="url"
              type="url"
              inputMode="url"
              label="Link"
              defaultValue={resource?.url}
              error={e.url}
              hint="For Toastmasters material, link to toastmasters.org. Do not upload copies."
            />
            <Select id="resource-category" name="category" label="Group" options={RESOURCE_CATEGORIES} defaultValue={resource?.category} placeholder="Choose a group" error={e.category} />
            <TextArea id="resource-note" name="note" label="Note" optional defaultValue={resource?.note} error={e.note} rows={2} hint="One line under the title, if it needs one." />
            <Switch
              id="resource-published"
              name="published"
              label="Show to members"
              explanation="When this is on, signed-in members see it. Turn it off to keep it as a draft only admins see."
              defaultChecked={resource?.published ?? true}
            />
          </div>
        </>
      )}
    </FormFrame>
  );
}

export function TestimonialForm({ testimonial, people, action }: { testimonial: AdminTestimonial | null; people: PersonOption[]; action: Action }) {
  return (
    <FormFrame label={testimonial ? "Edit quote" : "Add a quote"} action={action} submit={testimonial ? "Save changes" : "Add this quote"}>
      {(e) => (
        <>
          {testimonial && <input type="hidden" name="id" value={testimonial.id} />}
          <div className={`${cardClass} space-y-5`}>
            <Select
              id="t-person"
              name="person_id"
              label="Whose words"
              options={personOptions(people)}
              defaultValue={testimonial?.personId}
              placeholder="Choose a person"
              error={e.person_id}
              hint='From the People list. The quote shows only if "Show this person on the website" is on for them.'
            />
            <TextArea id="t-quote" name="quote" label="Their words" defaultValue={testimonial?.quote} error={e.quote} rows={5} hint={`Up to ${QUOTE_MAX} characters, exactly as they said it.`} />
            <Input
              id="t-byline"
              name="byline"
              label="Line under their name (optional)"
              defaultValue={testimonial?.byline ?? ""}
              error={e.byline}
              hint={`For example "Founding member" or "Charter President". One line, up to ${BYLINE_MAX} characters. Their current ExCom role is added before it on its own.`}
            />
            <Switch
              id="t-consent"
              name="consent"
              label="They said yes to this quote"
              explanation="Turn this on only after the person has agreed that these words, with their name, can be on the website. Without it the quote is never shown."
              defaultChecked={testimonial?.consent ?? false}
            />
            <Switch id="t-published" name="published" label="Show on the website" explanation={PUBLISHED_EXPLAIN} defaultChecked={testimonial?.published ?? true} />
          </div>
        </>
      )}
    </FormFrame>
  );
}

export function OfficerForm({ officer, people, action, defaultTerm }: { officer: AdminOfficer | null; people: PersonOption[]; action: Action; defaultTerm: string }) {
  return (
    <FormFrame label={officer ? "Edit officer" : "Add an officer"} action={action} submit={officer ? "Save changes" : "Add this officer"}>
      {(e) => (
        <>
          {officer && <input type="hidden" name="id" value={officer.id} />}
          <div className={`${cardClass} space-y-5`}>
            <Input id="o-term" name="term_label" label="Term" defaultValue={officer?.termLabel ?? defaultTerm} error={e.term_label} hint="Like 2026-27. For a half-year term, the year and the month it starts: 2027-01 or 2026-07." autoComplete="off" />
            <Select
              id="o-role"
              name="role"
              label="Role"
              options={OFFICER_ROLES.map((r) => ({ value: r, label: r }))}
              defaultValue={officer?.role}
              placeholder="Choose a role"
              error={e.role}
            />
            <Select
              id="o-person"
              name="person_id"
              label="Who"
              options={personOptions(people)}
              defaultValue={officer?.personId}
              placeholder="Choose a person"
              error={e.person_id}
            />
            <Input
              id="o-order"
              name="sort_order"
              type="number"
              inputMode="numeric"
              label="Sort order"
              optional
              defaultValue={officer?.sortOrder}
              error={e.sort_order}
              hint="Leave empty to use the usual order of roles. The website always lists officers in the standard Toastmasters order first."
            />
            <CountedTextArea
              id="o-note"
              name="note"
              label="Note from this officer"
              optional
              max={OFFICER_NOTE_MAX}
              defaultValue={officer?.note}
              error={e.note}
              hint={
                <>
                  3 or 4 lines on what this role taught you. Plain text. It shows on Our ExCom under their name and role, only while
                  &quot;Show this person on the website&quot; is on for them in People.
                </>
              }
            />
          </div>
        </>
      )}
    </FormFrame>
  );
}

/**
 * Add a new leader from a meeting's screen: a name and their role at the
 * meeting. The server adds them as a guest of honour with every switch off
 * and lists them as a chief guest; the page then reloads with them in the list.
 */
export function AddLeaderForm({ meetingId, action }: { meetingId: string; action: Action }) {
  return (
    <FormFrame label="Add a new leader" action={action} submit="Add this leader">
      {(e) => (
        <div className={`${cardClass} space-y-5`}>
          <input type="hidden" name="meeting_id" value={meetingId} />
          <Input id="l-name" name="full_name" label="Leader's full name" error={e.leader_name} autoComplete="off" />
          <Input
            id="l-role"
            name="role_label"
            label="Their role at this meeting"
            optional
            error={e.leader_role}
            hint={`For example District Director, Program Quality Director, Club Mentor or Chief Guest. Up to ${ROLE_LABEL_MAX} characters.`}
            autoComplete="off"
          />
        </div>
      )}
    </FormFrame>
  );
}

/** Delete with a second, clear tap. A details element, so it needs no JavaScript to open. */
export function DeleteButton({
  id,
  action,
  what,
  name,
  note = "This removes it from the website and from the admin pages. It cannot be undone.",
}: {
  id: string;
  action: Action;
  what: string;
  /** Whose row this is, read out to screen readers so each Delete button is distinct. */
  name?: string;
  note?: string;
}) {
  const [state, run, pending] = useActionState(action, IDLE);
  return (
    <details className="rounded-card border border-cool-gray bg-white p-4 sm:p-6">
      <summary className="inline-flex min-h-11 cursor-pointer items-center font-semibold text-true-maroon underline underline-offset-4">
        Delete this {what}
        {name && <span className="sr-only"> ({name})</span>}
      </summary>
      <form action={run} className="mt-4 space-y-3">
        <input type="hidden" name="id" value={id} />
        <p>{note}</p>
        <button type="submit" disabled={pending} className={buttonClasses("secondary", "border-true-maroon text-true-maroon")}>
          {pending ? "Deleting..." : `Yes, delete this ${what}`}
          {name && <span className="sr-only"> ({name})</span>}
        </button>
        {state.status === "error" && <Notice tone="error">{state.message}</Notice>}
      </form>
    </details>
  );
}

/** Up and down buttons for one row of an ordered list. */
export function MoveButtons({ id, action, label, first, last }: { id: string; action: Action; label: string; first: boolean; last: boolean }) {
  const [state, run, pending] = useActionState(action, IDLE);
  const small = buttonClasses("secondary", "min-h-11 px-4 py-2 text-small");
  return (
    <form action={run} className="space-y-2">
      <input type="hidden" name="id" value={id} />
      <div className="flex gap-2">
        <button type="submit" name="direction" value="up" disabled={pending || first} className={small}>
          Move up<span className="sr-only"> ({label})</span>
        </button>
        <button type="submit" name="direction" value="down" disabled={pending || last} className={small}>
          Move down<span className="sr-only"> ({label})</span>
        </button>
      </div>
      {state.status === "error" && <Notice tone="error">{state.message}</Notice>}
    </form>
  );
}
