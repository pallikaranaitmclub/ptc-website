"use client";

import Link from "next/link";
import { useActionState, useState } from "react";
import { IDLE, type AdminActionState } from "@/lib/admin/action-state";
import { buttonClasses } from "@/components/ui/Button";
import { ConfirmTwoStepButton, ConfirmTwoStepDialog } from "./TwoStepForms";
import { Input, Notice, cardClass, linkClass } from "./ui";

type Action = (prev: AdminActionState, fd: FormData) => Promise<AdminActionState>;

export type TeamRow = {
  userId: string;
  label: string;
  since: string;
  isYou: boolean;
  email: string;
  /** The admin's two-step sign-in in words; null when the website does not have it yet. */
  twoStep: string | null;
  canConfirmTwoStep: boolean;
  canSetUpTwoStep: boolean;
};

function RemoveButton({ row, run, pending }: { row: TeamRow; run: (fd: FormData) => void; pending: boolean }) {
  const [asking, setAsking] = useState(false);
  if (!asking) {
    return (
      <button type="button" onClick={() => setAsking(true)} className={buttonClasses("secondary", "min-h-11 px-4 py-2")}>
        {row.isYou ? "Remove myself" : "Remove"}
        <span className="sr-only"> {row.label}</span>
      </button>
    );
  }
  return (
    <form action={run} className="space-y-3 rounded-button border-2 border-true-maroon p-3">
      <input type="hidden" name="user_id" value={row.userId} />
      <p className="font-semibold text-true-maroon">
        {row.isYou ? "Remove yourself as an admin? You will lose access to these pages." : `Remove ${row.label} as an admin?`}
      </p>
      <div className="flex flex-wrap gap-2">
        <button type="submit" disabled={pending} className={buttonClasses("primary", "min-h-11 px-4 py-2")}>
          Yes, remove
        </button>
        <button type="button" onClick={() => setAsking(false)} className={buttonClasses("secondary", "min-h-11 px-4 py-2")}>
          No, keep
        </button>
      </div>
    </form>
  );
}

/** One admin: who, since when, their two-step sign-in, and the buttons. The confirm step opens under the text below lg. */
function AdminRow({ r, runRemove, removing, runConfirm, confirming }: { r: TeamRow; runRemove: (fd: FormData) => void; removing: boolean; runConfirm: (fd: FormData) => void; confirming: boolean }) {
  const [confirmingTwoStep, setConfirmingTwoStep] = useState(false);
  const [back, setBack] = useState(false);
  return (
    <li className={`${cardClass} flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between`} data-testid="admin-row">
      <div className="min-w-0">
        <p className="font-heading font-semibold break-all text-ink">{r.label}</p>
        <p className="text-small text-ink-soft">Admin since {r.since}</p>
        {r.twoStep && (
          <p className="text-small text-ink-soft" data-testid="admin-two-step">
            {r.twoStep}
            {r.canSetUpTwoStep && (
              <>
                .{" "}
                <Link href="/admin/two-step" className={`${linkClass} inline-flex min-h-11 items-center`}>
                  Set up two-step sign-in
                </Link>
              </>
            )}
          </p>
        )}
      </div>
      {r.canConfirmTwoStep && confirmingTwoStep && (
        <div className="order-last basis-full lg:order-none lg:max-w-md lg:basis-auto">
          <ConfirmTwoStepDialog userId={r.userId} email={r.email} run={runConfirm} pending={confirming} onNo={() => {
              setBack(true);
              setConfirmingTwoStep(false);
            }}
          />
        </div>
      )}
      {/* one question at a time: Remove is away while the confirm question is open */}
      {!(r.canConfirmTwoStep && confirmingTwoStep) && (
        <div className="flex flex-col gap-2 sm:items-end">
          {r.canConfirmTwoStep && <ConfirmTwoStepButton email={r.email} back={back} onAsk={() => setConfirmingTwoStep(true)} />}
          <RemoveButton row={r} run={runRemove} pending={removing} />
        </div>
      )}
    </li>
  );
}

export function TeamManager({ rows, add, remove, confirmTwoStep }: { rows: TeamRow[]; add: Action; remove: Action; confirmTwoStep: Action }) {
  const [addState, runAdd, adding] = useActionState(add, IDLE);
  const [removeState, runRemove, removing] = useActionState(remove, IDLE);
  const [confirmState, runConfirm, confirming] = useActionState(confirmTwoStep, IDLE);
  return (
    <div className="space-y-8">
      <div aria-live="polite">
        {removeState.status === "error" && <Notice tone="error">{removeState.message}</Notice>}
        {removeState.status === "ok" && <Notice tone="ok">{removeState.message}</Notice>}
        {confirmState.status === "error" && <Notice tone="error">{confirmState.message}</Notice>}
        {confirmState.status === "ok" && <Notice tone="ok">{confirmState.message}</Notice>}
      </div>
      <ul className="space-y-3" aria-label="Admins">
        {rows.map((r) => (
          <AdminRow key={r.userId} r={r} runRemove={runRemove} removing={removing} runConfirm={runConfirm} confirming={confirming} />
        ))}
      </ul>

      <section aria-labelledby="add-admin" className={`${cardClass} space-y-4`}>
        <h2 id="add-admin" className="text-h3 font-semibold text-loyal-blue">
          Add an admin by email
        </h2>
        <ol className="list-decimal space-y-1 pl-5 text-small">
          <li>The website owner invites the person by email in Supabase (Authentication, Users, Invite user).</li>
          <li>The person opens the invite and sets a password.</li>
          <li>Enter the email they were invited with below.</li>
        </ol>
        <form action={runAdd} className="space-y-4" noValidate>
          {addState.status === "ok" && <Notice tone="ok">{addState.message}</Notice>}
          <Input
            id="new-admin"
            name="email"
            type="email"
            label="Their email"
            hint="The email the website owner invited."
            inputMode="email"
            autoComplete="off"
            error={addState.status === "error" ? addState.fieldErrors.email ?? addState.message : undefined}
          />
          <button type="submit" disabled={adding} className={buttonClasses("primary", "w-full sm:w-auto")}>
            {adding ? "Adding..." : "Add as admin"}
          </button>
        </form>
      </section>
    </div>
  );
}
