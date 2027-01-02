"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import { IDLE, type AdminActionState } from "@/lib/admin/action-state";
import { ADMIN_MESSAGES } from "@/lib/admin/messages";
import { buttonClasses } from "@/components/ui/Button";
import { Input, Notice, cardClass } from "./ui";

type Action = (prev: AdminActionState, fd: FormData) => Promise<AdminActionState>;

export const APP_CODE_LABEL = "6 digit code from your authenticator app";
const CODE_INPUT_ID = "app-code";

function CodeInput({ error }: { error?: string }) {
  return <Input id={CODE_INPUT_ID} name="code" label={APP_CODE_LABEL} inputMode="numeric" autoComplete="one-time-code" error={error} />;
}

/** Puts the cursor in the code field each time `when` changes to something truthy (an error came back, or the field just appeared). */
function useCodeFocus(when: unknown) {
  useEffect(() => {
    if (when) document.getElementById(CODE_INPUT_ID)?.focus();
  }, [when]);
}

/**
 * The code step: after the password at sign-in, and before a new password.
 * One field, one button. A wrong code shows under the field; the cursor goes
 * back to the field after any error.
 */
export function AppCodeForm({ action, notice, label = "Continue" }: { action: Action; notice?: string; label?: string }) {
  const [state, run, pending] = useActionState(action, IDLE);
  useCodeFocus(state.status === "error" ? state : null);
  const banner = state.status === "error" && state.message ? state.message : null;
  return (
    <form action={run} aria-label="Two-step sign-in" className="space-y-4" noValidate>
      {banner ? <Notice tone="error">{banner}</Notice> : notice ? <Notice tone="info">{notice}</Notice> : null}
      <CodeInput error={state.fieldErrors.code} />
      <button type="submit" disabled={pending} className={buttonClasses("primary", "w-full sm:w-auto")}>
        {pending ? "Checking..." : label}
      </button>
      <p className="text-small text-ink-soft">{ADMIN_MESSAGES.lostPhone}</p>
    </form>
  );
}

export type TwoStepSetupView = { status: "idle" | "ready" | "error"; message: string; qr: string; key: string; replaced: boolean };
type StartAction = (prev: TwoStepSetupView) => Promise<TwoStepSetupView>;

const SETUP_IDLE: TwoStepSetupView = { status: "idle", message: "", qr: "", key: "", replaced: false };

/** Copies the setup key, for an admin whose authenticator app is on this same phone. */
function CopyKeyButton({ value }: { value: string }) {
  const [copied, setCopied] = useState(false);
  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }
  return (
    <>
      <button type="button" onClick={copy} className={buttonClasses("secondary", "w-full sm:w-auto")}>
        Copy key
      </button>
      <span role="status" className="text-small font-semibold text-loyal-blue">
        {copied ? "Key copied." : ""}
      </span>
    </>
  );
}

/**
 * Setting up an authenticator app in two steps on one page: start (the server
 * answers with the QR picture and the key), then the first code from the
 * app. The picture and the key live only in this form's state: a reload
 * starts again with a new key.
 */
export function TwoStepSetup({ start, finish }: { start: StartAction; finish: Action }) {
  const [setup, runStart, starting] = useActionState(start, SETUP_IDLE);
  const [state, runFinish, finishing] = useActionState(finish, IDLE);
  const ready = setup.status === "ready";
  useCodeFocus(ready ? setup : null);
  useCodeFocus(state.status === "error" ? state : null);
  if (!ready) {
    return (
      <form action={runStart} aria-label="Set up two-step sign-in" className="space-y-6">
        <p className="text-ink-soft">
          A second step for your admin sign-in: after your password, you enter a 6 digit code from an authenticator app on your phone, for example Google Authenticator or Microsoft
          Authenticator. Install one first.
        </p>
        {setup.status === "error" && <Notice tone="error">{setup.message}</Notice>}
        <button type="submit" disabled={starting} className={buttonClasses("primary", "w-full sm:w-auto")}>
          {starting ? "Starting..." : "Set up two-step sign-in"}
        </button>
      </form>
    );
  }
  const banner = state.status === "error" && state.message ? state.message : null;
  return (
    <form action={runFinish} aria-label="Set up two-step sign-in" className="space-y-4" noValidate>
      {banner && <Notice tone="error">{banner}</Notice>}
      <CodeInput error={state.fieldErrors.code} />
      <button type="submit" disabled={finishing} className={buttonClasses("primary", "w-full sm:w-auto")}>
        {finishing ? "Checking..." : "Turn on two-step sign-in"}
      </button>
      <p>Scan this picture with your authenticator app, or type the key into it. Then enter the code the app shows.</p>
      {setup.replaced && <Notice tone="info">This is a new key. Delete the earlier entry in your app.</Notice>}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
        <div className="w-48 shrink-0 border border-cool-gray bg-white p-1" data-testid="two-step-qr" dangerouslySetInnerHTML={{ __html: setup.qr }} />
        <div className="min-w-0 space-y-2 text-small">
          <p>
            <span className="block font-semibold text-ink">Key</span>
            <span className="font-mono text-ink" data-testid="two-step-key">
              {(setup.key.match(/.{1,4}/g) ?? []).map((group, i) => (
                <span key={i} className="mr-2 inline-block">
                  {group}
                </span>
              ))}
            </span>
          </p>
          <CopyKeyButton value={setup.key} />
        </div>
      </div>
      <p className="text-small text-ink-soft">On this phone? Copy the key, then in your app choose &apos;Enter a setup key&apos; and paste it.</p>
    </form>
  );
}

/** The two buttons of a confirm step; the cursor starts on "No, not yet". */
function ConfirmButtons({ yes, pending, onNo }: { yes: string; pending: boolean; onNo: () => void }) {
  const no = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    no.current?.focus();
  }, []);
  return (
    <div className="flex flex-wrap gap-2">
      <button type="submit" disabled={pending} className={buttonClasses("secondary", "min-h-11 px-4 py-2")}>
        {yes}
      </button>
      <button ref={no} type="button" onClick={onNo} className={buttonClasses("secondary", "min-h-11 px-4 py-2")}>
        No, not yet
      </button>
    </div>
  );
}

/** Team: "Confirm two-step" beside an admin whose authenticator app waits for another admin. */
export function ConfirmTwoStepButton({ email, onAsk }: { email: string; onAsk: () => void }) {
  return (
    <button type="button" onClick={onAsk} className={buttonClasses("secondary", "min-h-11 px-4 py-2")}>
      Confirm two-step
      <span className="sr-only"> for {email}</span>
    </button>
  );
}

/** Team: the confirm step for one admin's two-step sign-in. */
export function ConfirmTwoStepDialog({ userId, email, run, pending, onNo }: { userId: string; email: string; run: (fd: FormData) => void; pending: boolean; onNo: () => void }) {
  return (
    <form action={run} className="space-y-3 rounded-button border-2 border-loyal-blue p-3" data-testid="confirm-two-step">
      <input type="hidden" name="user_id" value={userId} />
      <p className="font-semibold text-ink">
        Confirm two-step for <span className="break-all">{email}</span>? Check with them first, in person or by phone, that they set it up just now.
      </p>
      <ConfirmButtons yes="Yes, confirm" pending={pending} onNo={onNo} />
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
  admins,
  viewerConfirmed,
  action,
}: {
  required: boolean;
  /** How many admins have two-step sign-in. */
  confirmed: number;
  /** How many admins there are. */
  admins: number;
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
        <>
          <p className="text-small text-ink-soft">
            {confirmed} of {admins} admins have two-step sign-in.
          </p>
          <button type="button" onClick={() => setAsking(true)} className={buttonClasses("secondary", "w-full sm:w-auto")}>
            Turn on
          </button>
        </>
      ) : (
        <form action={run} className="space-y-3 rounded-button border-2 border-loyal-blue p-3">
          <p className="font-semibold text-ink">
            Require two-step sign-in for all admins? Admins who have not set it up will see only the setup page until they do and another admin confirms them. This cannot be turned off
            from the website. Only the website owner can turn it off.
          </p>
          <ConfirmButtons yes="Yes, turn on" pending={pending} onNo={() => setAsking(false)} />
        </form>
      )}
    </section>
  );
}
