"use client";

import Link from "next/link";
import { useActionState, useEffect, useRef, useState, type FormEvent } from "react";
import { Input, Notice, linkClass } from "@/components/admin/ui";
import { FieldError, describedBy, inputBase, inputBorder } from "@/components/forms/Fields";
import { Turnstile, type TurnstileHandle } from "@/components/forms/Turnstile";
import { buttonClasses } from "@/components/ui/Button";
import { IDLE, type AdminActionState } from "@/lib/admin/action-state";
import { MEMBER_MESSAGES } from "@/lib/members/messages";
import { MEMBER_LOGIN_IDLE, type MemberLoginState } from "@/lib/members/login-state";

type Action = (prev: MemberLoginState, fd: FormData) => Promise<MemberLoginState>;
type FormAction = (prev: AdminActionState, fd: FormData) => Promise<AdminActionState>;
type Props = { requestCode: Action; verifyCode: Action; siteKey: string; notice?: string };

/**
 * The Turnstile widget may still be working, or ask the visitor to tick its
 * box, when they press the button. The form then waits and sends itself as
 * soon as the widget has its token, so nobody has to press twice.
 */
function useHumanCheck() {
  const formRef = useRef<HTMLFormElement>(null);
  const turnstile = useRef<TurnstileHandle>(null);
  const [waiting, setWaiting] = useState(false);
  const pressed = useRef(false);
  const onSubmit = (e: FormEvent<HTMLFormElement>) => {
    if (turnstile.current?.hasToken()) return;
    e.preventDefault();
    pressed.current = true;
    setWaiting(true);
  };
  const onToken = () => {
    if (!pressed.current) return;
    pressed.current = false;
    setWaiting(false);
    formRef.current?.requestSubmit();
  };
  return { formRef, turnstile, waiting, onSubmit, onToken };
}

/** The usual member sign-in: email and password, with the way to set or reset the password. */
export function MemberPasswordLoginForm({ action, siteKey, notice }: { action: FormAction; siteKey: string; notice?: string }) {
  const [state, run, pending] = useActionState(action, IDLE);
  const [email, setEmail] = useState("");
  const { formRef, turnstile, waiting, onSubmit, onToken } = useHumanCheck();
  // A token works once: after any error, fetch a new one.
  useEffect(() => {
    if (state.status === "error") turnstile.current?.reset();
  }, [state, turnstile]);
  return (
    <div className="space-y-8">
      <form
        ref={formRef}
        action={(fd) => {
          setEmail(String(fd.get("email") ?? ""));
          run(fd);
        }}
        onSubmit={onSubmit}
        aria-label="Sign in"
        className="space-y-6"
        noValidate
      >
        {state.status === "error" ? <Notice tone="error">{state.message}</Notice> : notice ? <Notice tone="ok">{notice}</Notice> : null}
        <Input key={email} id="member-email" name="email" type="email" label="Email" autoComplete="username" inputMode="email" defaultValue={email} error={state.fieldErrors.email} />
        <Input id="member-password" name="password" type="password" label="Password" autoComplete="current-password" error={state.fieldErrors.password} />
        {waiting && <Notice tone="info">{MEMBER_MESSAGES.humanCheck}</Notice>}
        <Turnstile ref={turnstile} siteKey={siteKey} action="member_login" formRef={formRef} onToken={onToken} />
        <button type="submit" disabled={pending} className={buttonClasses("primary", "w-full sm:w-auto")}>
          {pending ? "Signing in..." : "Sign in"}
        </button>
      </form>
      <div className="border-t border-cool-gray pt-6">
        <p className="text-ink-soft">First time here, or forgot your password?</p>
        <Link href="/members/password" className={`${linkClass} inline-flex min-h-11 items-center`}>
          Set or reset my password
        </Link>
      </div>
    </div>
  );
}

/** After the email code: choose the password. The hidden email lets the phone's password manager save the pair. */
export function MemberNewPasswordForm({ action, email }: { action: FormAction; email: string | null }) {
  const [state, run, pending] = useActionState(action, IDLE);
  const [show, setShow] = useState(false);
  const type = show ? "text" : "password";
  return (
    <form action={run} aria-label="Choose a password" className="space-y-6" noValidate>
      {state.status === "error" && <Notice tone="error">{state.message}</Notice>}
      <input type="text" name="username" autoComplete="username" defaultValue={email ?? ""} readOnly hidden />
      <Input
        id="new-password"
        name="password"
        type={type}
        label="New password"
        hint="At least 10 characters. A short sentence only you know works well."
        autoComplete="new-password"
        error={state.fieldErrors.password}
      />
      <Input id="new-password-again" name="password_again" type={type} label="New password again" autoComplete="new-password" error={state.fieldErrors.password_again} />
      <label className="flex min-h-11 items-center gap-3">
        <input type="checkbox" checked={show} onChange={(e) => setShow(e.target.checked)} className="size-5" />
        Show what I type
      </label>
      <button type="submit" disabled={pending} className={buttonClasses("primary", "w-full sm:w-auto")}>
        {pending ? "Saving..." : "Save my password"}
      </button>
      <p>
        <Link href="/members" className={`${linkClass} inline-flex min-h-11 items-center`}>
          Not now, go to My profile
        </Link>
      </p>
    </form>
  );
}

/**
 * Set or reset the password, first the email code in two steps: the email (with the Turnstile widget, action
 * member_login), then the 6 digit code from the email. "Get a new code" goes
 * back to the email step with the email filled in, since every code request
 * needs a fresh Turnstile token.
 */
export function MemberCodeForm({ requestCode, verifyCode, siteKey, notice, email: knownEmail = "" }: Props & { email?: string }) {
  const [round, setRound] = useState(0);
  const [email, setEmail] = useState(knownEmail);
  return (
    <CodeRound
      key={round}
      requestCode={requestCode}
      verifyCode={verifyCode}
      siteKey={siteKey}
      notice={round === 0 ? notice : undefined}
      startEmail={email}
      onNewCode={(value) => {
        setEmail(value);
        setRound((r) => r + 1);
      }}
    />
  );
}

function CodeRound({ requestCode, verifyCode, siteKey, notice, startEmail, onNewCode }: Props & { startEmail: string; onNewCode: (email: string) => void }) {
  const [sent, runRequest, requesting] = useActionState(requestCode, MEMBER_LOGIN_IDLE);
  const [checked, runVerify, verifying] = useActionState(verifyCode, MEMBER_LOGIN_IDLE);
  const { formRef, turnstile, waiting, onSubmit, onToken } = useHumanCheck();

  // A token works once: after any error, fetch a new one.
  useEffect(() => {
    if (sent.status === "error") turnstile.current?.reset();
  }, [sent, turnstile]);

  // The code step answers "email" only when the email from step 1 went missing: then start again.
  const backToEmail = checked.status === "error" && checked.step === "email";
  if (sent.step === "code" && !backToEmail) {
    const email = sent.email;
    return (
      <div className="space-y-6">
        <form action={runVerify} aria-label="Enter your code" className="space-y-6" noValidate>
          {checked.status === "error" ? <Notice tone="error">{checked.message}</Notice> : <Notice tone="ok">{sent.message}</Notice>}
          <p className="text-ink-soft">
            We sent it to <span className="font-semibold text-ink break-all">{email}</span>.
          </p>
          <input type="hidden" name="email" value={email} />
          <CodeInput error={checked.fieldErrors.code} />
          <button type="submit" disabled={verifying} className={buttonClasses("primary", "w-full sm:w-auto")}>
            {verifying ? "Checking..." : "Continue"}
          </button>
        </form>
        <div>
          <p className="text-small text-ink-soft">No email after a few minutes, or the code has expired?</p>
          <button type="button" onClick={() => onNewCode(email)} className={buttonClasses("secondary", "mt-2 w-full sm:w-auto")}>
            Get a new code
          </button>
        </div>
      </div>
    );
  }

  const message = checked.status === "error" ? checked.message : sent.status === "error" ? sent.message : null;
  return (
    <form ref={formRef} action={runRequest} onSubmit={onSubmit} aria-label="Get a code" className="space-y-6" noValidate>
      {message ? <Notice tone="error">{message}</Notice> : notice ? <Notice tone="ok">{notice}</Notice> : null}
      <Input
        key={sent.email || startEmail}
        id="member-email"
        name="email"
        type="email"
        label="Email"
        autoComplete="email"
        inputMode="email"
        defaultValue={sent.email || startEmail}
        error={sent.fieldErrors.email}
      />
      {waiting && <Notice tone="info">{MEMBER_MESSAGES.humanCheck}</Notice>}
      <Turnstile ref={turnstile} siteKey={siteKey} action="member_login" formRef={formRef} onToken={onToken} />
      <button type="submit" disabled={requesting} className={buttonClasses("primary", "w-full sm:w-auto")}>
        {requesting ? "Sending..." : "Send me a code"}
      </button>
    </form>
  );
}

/** The code box: digits only on phones, filled in from the email by the phone's keyboard where it can. */
function CodeInput({ error }: { error?: string }) {
  const errorId = "member-code-error";
  return (
    <div>
      <label htmlFor="member-code" className="block font-semibold text-ink">
        6 digit code
      </label>
      <input
        id="member-code"
        name="code"
        type="text"
        inputMode="numeric"
        autoComplete="one-time-code"
        maxLength={7}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy(error && errorId)}
        className={`mt-2 ${inputBase} ${inputBorder} max-w-48 font-heading tracking-widest`}
      />
      <FieldError id={errorId}>{error}</FieldError>
    </div>
  );
}
