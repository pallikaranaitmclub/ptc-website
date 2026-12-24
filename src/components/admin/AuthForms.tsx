"use client";

import Link from "next/link";
import { useActionState, useEffect, useRef } from "react";
import { IDLE, type AdminActionState } from "@/lib/admin/action-state";
import { Turnstile, type TurnstileHandle } from "@/components/forms/Turnstile";
import { buttonClasses } from "@/components/ui/Button";
import { Input, Notice, linkClass } from "./ui";

type Action = (prev: AdminActionState, fd: FormData) => Promise<AdminActionState>;

/**
 * The Turnstile widget for a sign-in form. Its token goes with the form as
 * cf-turnstile-response; a token works once, so after any error a new one is
 * fetched.
 */
function useTurnstileReset(state: AdminActionState) {
  const formRef = useRef<HTMLFormElement>(null);
  const turnstile = useRef<TurnstileHandle>(null);
  useEffect(() => {
    if (state.status === "error") turnstile.current?.reset();
  }, [state]);
  return { formRef, turnstile };
}

export function LoginForm({ action, siteKey, notice }: { action: Action; siteKey: string; notice?: string }) {
  const [state, run, pending] = useActionState(action, IDLE);
  const { formRef, turnstile } = useTurnstileReset(state);
  return (
    <form ref={formRef} action={run} aria-label="Sign in" className="space-y-6" noValidate>
      {state.status === "error" ? <Notice tone="error">{state.message}</Notice> : notice ? <Notice tone="ok">{notice}</Notice> : null}
      <Input id="email" name="email" type="email" label="Email" autoComplete="email" inputMode="email" error={state.fieldErrors.email} />
      <Input id="password" name="password" type="password" label="Password" autoComplete="current-password" error={state.fieldErrors.password} />
      <Turnstile ref={turnstile} siteKey={siteKey} action="admin_login" formRef={formRef} />
      <button type="submit" disabled={pending} className={buttonClasses("primary", "w-full sm:w-auto")}>
        {pending ? "Signing in..." : "Sign in"}
      </button>
      <p>
        <Link href="/admin/forgot" className={linkClass}>
          Forgot your password?
        </Link>
      </p>
    </form>
  );
}

export function ForgotForm({ action, siteKey }: { action: Action; siteKey: string }) {
  const [state, run, pending] = useActionState(action, IDLE);
  const { formRef, turnstile } = useTurnstileReset(state);
  if (state.status === "ok") {
    return (
      <div className="space-y-6">
        <Notice tone="ok">{state.message}</Notice>
        <p>
          <Link href="/admin/login" className={linkClass}>
            Back to sign in
          </Link>
        </p>
      </div>
    );
  }
  return (
    <form ref={formRef} action={run} aria-label="Reset password" className="space-y-6" noValidate>
      {state.status === "error" && <Notice tone="error">{state.message}</Notice>}
      <Input id="email" name="email" type="email" label="Your email" autoComplete="email" inputMode="email" error={state.fieldErrors.email} />
      <Turnstile ref={turnstile} siteKey={siteKey} action="admin_reset" formRef={formRef} />
      <button type="submit" disabled={pending} className={buttonClasses("primary", "w-full sm:w-auto")}>
        {pending ? "Sending..." : "Send me a reset link"}
      </button>
      <p>
        <Link href="/admin/login" className={linkClass}>
          Back to sign in
        </Link>
      </p>
    </form>
  );
}

export function NewPasswordForm({ action }: { action: Action }) {
  const [state, run, pending] = useActionState(action, IDLE);
  if (state.status === "ok") {
    return (
      <div className="space-y-6">
        <Notice tone="ok">{state.message}</Notice>
        <Link href="/admin" className={buttonClasses("primary")}>
          Go to the admin dashboard
        </Link>
      </div>
    );
  }
  return (
    <form action={run} aria-label="Choose a new password" className="space-y-6" noValidate>
      {state.status === "error" && <Notice tone="error">{state.message}</Notice>}
      <Input id="password" name="password" type="password" label="New password" hint="At least 10 characters." autoComplete="new-password" error={state.fieldErrors.password} />
      <Input id="password_again" name="password_again" type="password" label="New password again" autoComplete="new-password" error={state.fieldErrors.password_again} />
      <button type="submit" disabled={pending} className={buttonClasses("primary", "w-full sm:w-auto")}>
        {pending ? "Saving..." : "Save my new password"}
      </button>
    </form>
  );
}
