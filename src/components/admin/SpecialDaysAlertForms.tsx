"use client";

import { Input, Notice, cardClass } from "@/components/admin/ui";
import { useAdminForm } from "@/components/admin/useAdminForm";
import { buttonClasses } from "@/components/ui/Button";
import type { AdminActionState } from "@/lib/admin/action-state";

type Action = (prev: AdminActionState, fd: FormData) => Promise<AdminActionState>;

/** Where the birthday alert goes, and a test send to that saved address. */
export function SpecialDaysAlertForms({ email, saveAction, testAction }: { email: string; saveAction: Action; testAction: Action }) {
  const save = useAdminForm(saveAction);
  const test = useAdminForm(testAction);
  const notice = (s: AdminActionState) => (
    <div role="status">
      {s.status === "error" && <Notice tone="error">{s.message}</Notice>}
      {s.status === "ok" && <Notice tone="ok">{s.message}</Notice>}
    </div>
  );
  return (
    <section aria-labelledby="alert-title" className={`${cardClass} space-y-4`} data-testid="special-days-alert">
      <h2 id="alert-title" className="text-h3 font-semibold text-loyal-blue">
        Morning alert
      </h2>
      <p>{email ? `On, to ${email}.` : "Off. Add an email address to turn it on."}</p>
      <form onSubmit={save.onSubmit} aria-label="Alert email" className="space-y-4" noValidate>
        {notice(save.state)}
        <Input
          id="alert_email"
          name="alert_email"
          type="email"
          inputMode="email"
          label="Send the alert to"
          defaultValue={email}
          error={save.state.fieldErrors.alert_email}
          hint="One email around 7 AM India time, only on a day someone has a birthday or anniversary. Leave it blank to turn the alert off."
          autoComplete="off"
        />
        <button type="submit" disabled={save.pending} className={buttonClasses("primary", "w-full sm:w-auto")}>
          {save.pending ? "Saving..." : "Save alert email"}
        </button>
      </form>
      {email && (
        <form onSubmit={test.onSubmit} aria-label="Test alert" className="space-y-2" noValidate>
          {notice(test.state)}
          <button type="submit" disabled={test.pending} className={buttonClasses("secondary", "w-full sm:w-auto")}>
            {test.pending ? "Sending..." : "Send a test alert"}
          </button>
        </form>
      )}
    </section>
  );
}
