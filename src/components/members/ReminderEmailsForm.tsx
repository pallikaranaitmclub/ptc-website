"use client";

import { useEffect, useRef } from "react";
import { Notice, Switch, cardClass } from "@/components/admin/ui";
import { useAdminForm } from "@/components/admin/useAdminForm";
import { buttonClasses } from "@/components/ui/Button";
import type { AdminActionState } from "@/lib/admin/action-state";

type Action = (prev: AdminActionState, fd: FormData) => Promise<AdminActionState>;

/** My profile: the member's own "Meeting reminder emails" switch, saved on its own. */
export function ReminderEmailsForm({ on, hasEmail, action }: { on: boolean; hasEmail: boolean; action: Action }) {
  const { state, pending, onSubmit } = useAdminForm(action);
  const noticeRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (state.status !== "idle") noticeRef.current?.focus();
  }, [state]);

  return (
    <form onSubmit={onSubmit} aria-label="Meeting reminder emails" className={`${cardClass} space-y-4`} noValidate data-testid="reminder-emails">
      <h2 className="text-h3 font-semibold text-loyal-blue">Meeting reminder emails</h2>
      <div ref={noticeRef} tabIndex={-1}>
        {state.status === "error" && <Notice tone="error">{state.message}</Notice>}
        {state.status === "ok" && <Notice tone="ok">{state.message}</Notice>}
      </div>
      <Switch
        id="m-weekly_emails"
        name="weekly_emails"
        label="Meeting reminder emails"
        explanation={
          hasEmail
            ? "Up to four short emails before each Sunday meeting: roles open, roles still open, speech details, and the final agenda."
            : "Up to four short emails before each Sunday meeting. The club has no email for you on file yet, so none are sent."
        }
        defaultChecked={on}
      />
      <button type="submit" disabled={pending} className={buttonClasses("secondary", "w-full sm:w-auto")}>
        {pending ? "Saving..." : "Save email choice"}
      </button>
    </form>
  );
}
