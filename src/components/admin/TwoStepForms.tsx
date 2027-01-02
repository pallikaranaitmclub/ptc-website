"use client";

import { useActionState, useState } from "react";
import { IDLE, type AdminActionState } from "@/lib/admin/action-state";
import { buttonClasses } from "@/components/ui/Button";
import { Input, Notice, cardClass } from "./ui";

type Action = (prev: AdminActionState, fd: FormData) => Promise<AdminActionState>;

export const APP_CODE_LABEL = "6 digit code from your authenticator app";

function CodeInput({ error }: { error?: string }) {
  return <Input id="app-code" name="code" label={APP_CODE_LABEL} inputMode="numeric" autoComplete="one-time-code" error={error} />;
}

/** The code step: after the password at sign-in, and before a new password. One field, one button. */
export function AppCodeForm({ action, notice, label = "Continue" }: { action: Action; notice?: string; label?: string }) {
  const [state, run, pending] = useActionState(action, IDLE);
  return (
    <form action={run} aria-label="Two-step sign-in" className="space-y-6" noValidate>
      {state.status === "error" ? <Notice tone="error">{state.message}</Notice> : notice ? <Notice tone="info">{notice}</Notice> : null}
      <CodeInput error={state.fieldErrors.code} />
      <button type="submit" disabled={pending} className={buttonClasses("primary", "w-full sm:w-auto")}>
        {pending ? "Checking..." : label}
      </button>
    </form>
  );
}

export type TwoStepSetupView = { status: "idle" | "ready" | "error"; message: string; qr: string; key: string };
type StartAction = (prev: TwoStepSetupView) => Promise<TwoStepSetupView>;

const SETUP_IDLE: TwoStepSetupView = { status: "idle", message: "", qr: "", key: "" };

/**
 * Setting up an authenticator app in two steps on one page: start (the server
 * answers with the QR picture and the key), then the first code from the
 * app. The picture and the key live only in this form's state: a reload
 * starts again with a new key.
 */
export function TwoStepSetup({ start, finish }: { start: StartAction; finish: Action }) {
  const [setup, runStart, starting] = useActionState(start, SETUP_IDLE);
  const [state, runFinish, finishing] = useActionState(finish, IDLE);
  if (setup.status !== "ready") {
    return (
      <form action={runStart} aria-label="Set up two-step sign-in" className="space-y-6">
        <p className="text-ink-soft">A second step for your admin sign-in: after your password, you enter a 6 digit code from an authenticator app on your phone.</p>
        {setup.status === "error" && <Notice tone="error">{setup.message}</Notice>}
        <button type="submit" disabled={starting} className={buttonClasses("primary", "w-full sm:w-auto")}>
          {starting ? "Starting..." : "Set up two-step sign-in"}
        </button>
      </form>
    );
  }
  return (
    <form action={runFinish} aria-label="Set up two-step sign-in" className="space-y-4" noValidate>
      {state.status === "error" && <Notice tone="error">{state.message}</Notice>}
      <p>Scan this picture with your authenticator app, or type the key into it. Then enter the code the app shows.</p>
      <div className="flex items-center gap-4">
        <div className="w-28 shrink-0 border border-cool-gray bg-white p-1" data-testid="two-step-qr" dangerouslySetInnerHTML={{ __html: setup.qr }} />
        <p className="min-w-0 text-small">
          <span className="block font-semibold text-ink">Key</span>
          <span className="font-mono text-ink" data-testid="two-step-key">
            {(setup.key.match(/.{1,4}/g) ?? []).map((group, i) => (
              <span key={i} className="mr-2 inline-block">
                {group}
              </span>
            ))}
          </span>
        </p>
      </div>
      <CodeInput error={state.fieldErrors.code} />
      <button type="submit" disabled={finishing} className={buttonClasses("primary", "w-full sm:w-auto")}>
        {finishing ? "Checking..." : "Turn on two-step sign-in"}
      </button>
    </form>
  );
}

/** Team: "Confirm two-step" beside an admin whose authenticator app waits for another admin. */
export function ConfirmTwoStepButton({ userId, email, run, pending }: { userId: string; email: string; run: (fd: FormData) => void; pending: boolean }) {
  const [asking, setAsking] = useState(false);
  if (!asking) {
    return (
      <button type="button" onClick={() => setAsking(true)} className={buttonClasses("secondary", "min-h-11 px-4 py-2")}>
        Confirm two-step
        <span className="sr-only"> for {email}</span>
      </button>
    );
  }
  return (
    <form action={run} className="space-y-3 rounded-button border-2 border-loyal-blue p-3">
      <input type="hidden" name="user_id" value={userId} />
      <p className="font-semibold text-ink">Confirm two-step for {email}? Check with them first, in person or by phone, that they set it up just now.</p>
      <div className="flex flex-wrap gap-2">
        <button type="submit" disabled={pending} className={buttonClasses("secondary", "min-h-11 px-4 py-2")}>
          Yes, confirm
        </button>
        <button type="button" onClick={() => setAsking(false)} className={buttonClasses("secondary", "min-h-11 px-4 py-2")}>
          No, not yet
        </button>
      </div>
    </form>
  );
}

type RequireAction = (prev: AdminActionState) => Promise<AdminActionState>;

/**
 * Settings: the switch "Require two-step sign-in for all admins". Off, it
 * can be turned on once two admins have two-step sign-in; on, there is no
 * control at all, because the website cannot turn it off.
 */
export function RequireTwoStepForm({
  required,
  confirmed,
  viewerConfirmed,
  action,
}: {
  required: boolean;
  /** How many admins have two-step sign-in. */
  confirmed: number;
  /** Whether the admin looking at the page has it. */
  viewerConfirmed: boolean;
  action: RequireAction;
}) {
  const [state, run, pending] = useActionState(action, IDLE);
  const [asking, setAsking] = useState(false);
  const on = required || state.status === "ok";
  return (
    <section aria-labelledby="two-step-switch" className={`${cardClass} space-y-4`} data-testid="two-step-switch">
      <h2 id="two-step-switch" className="text-h3 font-semibold text-loyal-blue">
        Two-step sign-in
      </h2>
      {state.status === "error" && <Notice tone="error">{state.message}</Notice>}
      {state.status === "ok" && <Notice tone="ok">{state.message}</Notice>}
      <p className="font-semibold text-ink">
        Require two-step sign-in for all admins: <span data-testid="two-step-switch-state">{on ? "On" : "Off"}</span>
      </p>
      {on ? (
        <p className="text-small text-ink-soft">This cannot be turned off from the website.</p>
      ) : confirmed < 2 ? (
        <>
          <p className="text-small text-ink-soft">Needs 2 admins with two-step sign-in. Now: {confirmed}.</p>
          <button type="button" disabled className={buttonClasses("secondary", "w-full sm:w-auto")}>
            Turn on
          </button>
        </>
      ) : !viewerConfirmed ? (
        <>
          <p className="text-small text-ink-soft">Set up two-step sign-in for your own login first.</p>
          <button type="button" disabled className={buttonClasses("secondary", "w-full sm:w-auto")}>
            Turn on
          </button>
        </>
      ) : !asking ? (
        <button type="button" onClick={() => setAsking(true)} className={buttonClasses("secondary", "w-full sm:w-auto")}>
          Turn on
        </button>
      ) : (
        <form action={run} className="space-y-3 rounded-button border-2 border-loyal-blue p-3">
          <p className="font-semibold text-ink">This cannot be turned off from the website</p>
          <div className="flex flex-wrap gap-2">
            <button type="submit" disabled={pending} className={buttonClasses("secondary", "min-h-11 px-4 py-2")}>
              Yes, turn on
            </button>
            <button type="button" onClick={() => setAsking(false)} className={buttonClasses("secondary", "min-h-11 px-4 py-2")}>
              No, not yet
            </button>
          </div>
        </form>
      )}
    </section>
  );
}
