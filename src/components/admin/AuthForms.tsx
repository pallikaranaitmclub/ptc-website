"use client";

import Link from "next/link";
import { useActionState } from "react";
import { IDLE, type AdminActionState } from "@/lib/admin/action-state";
import { buttonClasses } from "@/components/ui/Button";
import { Input, Notice, linkClass } from "./ui";

type Action = (prev: AdminActionState, fd: FormData) => Promise<AdminActionState>;

export function LoginForm({ action, notice }: { action: Action; notice?: string }) {
  const [state, run, pending] = useActionState(action, IDLE);
  return (
    <form action={run} aria-label="Sign in" className="space-y-6" noValidate>
      {state.status === "error" ? <Notice tone="error">{state.message}</Notice> : notice ? <Notice tone="ok">{notice}</Notice> : null}
      <Input id="email" name="email" type="email" label="Email" autoComplete="email" inputMode="email" error={state.fieldErrors.email} />
      <Input id="password" name="password" type="password" label="Password" autoComplete="current-password" error={state.fieldErrors.password} />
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

export function ForgotForm({ action }: { action: Action }) {
  const [state, run, pending] = useActionState(action, IDLE);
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
    <form action={run} aria-label="Reset password" className="space-y-6" noValidate>
      {state.status === "error" && <Notice tone="error">{state.message}</Notice>}
      <Input id="email" name="email" type="email" label="Your email" autoComplete="email" inputMode="email" error={state.fieldErrors.email} />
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
      <Input id="password" name="password" type="password" label="New password" hint="At least 8 characters." autoComplete="new-password" error={state.fieldErrors.password} />
      <Input id="password_again" name="password_again" type="password" label="New password again" autoComplete="new-password" error={state.fieldErrors.password_again} />
      <button type="submit" disabled={pending} className={buttonClasses("primary", "w-full sm:w-auto")}>
        {pending ? "Saving..." : "Save my new password"}
      </button>
    </form>
  );
}
