"use client";

import { Notice, Switch, cardClass } from "@/components/admin/ui";
import { useAdminForm } from "@/components/admin/useAdminForm";
import { buttonClasses } from "@/components/ui/Button";
import type { AdminActionState } from "@/lib/admin/action-state";

type Action = (prev: AdminActionState, fd: FormData) => Promise<AdminActionState>;

function Result({ state }: { state: AdminActionState }) {
  return (
    <div role="status">
      {state.status === "error" && <Notice tone="error">{state.message}</Notice>}
      {state.status === "ok" && <Notice tone="ok">{state.message}</Notice>}
    </div>
  );
}

/** Settings: the master switch "Send weekly emails" (off by default). */
export function WeeklySwitchForm({ on, action }: { on: boolean; action: Action }) {
  const { state, pending, onSubmit } = useAdminForm(action);
  return (
    <form onSubmit={onSubmit} aria-label="Weekly emails" className={`${cardClass} space-y-4`} noValidate data-testid="weekly-switch">
      <h2 className="text-h3 font-semibold text-loyal-blue">Weekly emails</h2>
      <Result state={state} />
      <Switch
        id="weekly_emails_on"
        name="weekly_emails_on"
        label="Send weekly emails"
        explanation="Every day at 6:30 PM India time the website emails members about the next meeting booked on the website: roles open, still open, speech details and the final agenda. Members can stop them with one click. See the texts first on the Dashboard."
        defaultChecked={on}
      />
      <button type="submit" disabled={pending} className={buttonClasses("primary", "w-full sm:w-auto")}>
        {pending ? "Saving..." : "Save weekly emails"}
      </button>
    </form>
  );
}

/** Dashboard: sends one message to the signed-in admin's own email. */
export function WeeklyTestButton({ message, label, action }: { message: string; label: string; action: Action }) {
  const { state, pending, onSubmit } = useAdminForm(action);
  return (
    <form onSubmit={onSubmit} className="space-y-2" noValidate>
      <input type="hidden" name="message" value={message} />
      <button type="submit" disabled={pending} className={buttonClasses("secondary", "w-full sm:w-auto")}>
        {pending ? "Sending..." : "Send test to me"}
        <span className="sr-only"> ({label})</span>
      </button>
      <Result state={state} />
    </form>
  );
}
