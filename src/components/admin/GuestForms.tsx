"use client";

import { Input, Notice, Switch, cardClass } from "@/components/admin/ui";
import { useAdminForm } from "@/components/admin/useAdminForm";
import { buttonClasses } from "@/components/ui/Button";
import type { AdminActionState } from "@/lib/admin/action-state";
import type { GuestStage } from "@/lib/guests/planner";

type Action = (prev: AdminActionState, fd: FormData) => Promise<AdminActionState>;

function Result({ state }: { state: AdminActionState }) {
  return (
    <div role="status">
      {state.status === "error" && <Notice tone="error">{state.message}</Notice>}
      {state.status === "ok" && <Notice tone="ok">{state.message}</Notice>}
    </div>
  );
}

const STAGE_BUTTONS: { stage: Exclude<GuestStage, "registered">; label: string }[] = [
  { stage: "came", label: "Came" },
  { stage: "came_again", label: "Came again" },
  { stage: "joined", label: "Joined" },
];

/**
 * Guest list: one date and a button per stage. The date starts at the
 * visit date for a guest still Registered (spec pick 4), else today.
 */
export function GuestStageForm({ id, name, stage, date, action }: { id: string; name: string; stage: GuestStage; date: string; action: Action }) {
  const { state, pending, onSubmit } = useAdminForm(action);
  return (
    <form onSubmit={onSubmit} className="space-y-3" noValidate aria-label={`Stage for ${name}`} data-testid="guest-stage-form">
      <input type="hidden" name="id" value={id} />
      <Input id={`stage-date-${id}`} name="date" label="On" type="date" defaultValue={date} hint="The Sunday it happened." />
      <div className="flex flex-wrap gap-2">
        {STAGE_BUTTONS.map((b) => (
          <button
            key={b.stage}
            type="submit"
            name="stage"
            value={b.stage}
            disabled={pending}
            aria-pressed={stage === b.stage}
            className={buttonClasses(stage === b.stage ? "primary" : "secondary", "min-h-11 px-4 py-2 text-small")}
          >
            {b.label}
            <span className="sr-only"> ({name})</span>
          </button>
        ))}
        {stage !== "registered" && (
          <button type="submit" name="stage" value="registered" disabled={pending} className={buttonClasses("secondary", "min-h-11 px-4 py-2 text-small")}>
            Back to Registered
            <span className="sr-only"> ({name})</span>
          </button>
        )}
      </div>
      <Result state={state} />
    </form>
  );
}

/** Settings: the switch "Send guest emails" (off by default), separate from the weekly emails. */
export function GuestSwitchForm({ on, action }: { on: boolean; action: Action }) {
  const { state, pending, onSubmit } = useAdminForm(action);
  return (
    <form onSubmit={onSubmit} aria-label="Guest emails" className={`${cardClass} space-y-4`} noValidate data-testid="guest-switch">
      <h2 className="text-h3 font-semibold text-loyal-blue">Guest emails</h2>
      <Result state={state} />
      <Switch
        id="guest_emails_on"
        name="guest_emails_on"
        label="Send guest emails"
        explanation={"The website emails guests who gave an email: a welcome as soon as they register, and at 6:30 PM India time the day before their visit, a reminder. After you mark them as Came, those who ticked \u201cEmail me about future meetings\u201d get a thank-you and, from the Thursday after, an invitation to come again that Sunday. Every email has a stop link."}
        defaultChecked={on}
      />
      <button type="submit" disabled={pending} className={buttonClasses("primary", "w-full sm:w-auto")}>
        {pending ? "Saving..." : "Save guest emails"}
      </button>
    </form>
  );
}
