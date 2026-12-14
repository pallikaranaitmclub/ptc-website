"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import { Input, Notice } from "@/components/admin/ui";
import { FieldError, describedBy, inputBase, inputBorder } from "@/components/forms/Fields";
import { Turnstile, type TurnstileHandle } from "@/components/forms/Turnstile";
import { buttonClasses } from "@/components/ui/Button";
import { MEMBER_LOGIN_IDLE, type MemberLoginState } from "@/lib/members/login-state";

type Action = (prev: MemberLoginState, fd: FormData) => Promise<MemberLoginState>;
type Props = { requestCode: Action; verifyCode: Action; siteKey: string; notice?: string };

/**
 * Member sign-in in two steps: the email (with the Turnstile widget, action
 * member_login), then the 6 digit code from the email. "Get a new code" goes
 * back to the email step with the email filled in, since every code request
 * needs a fresh Turnstile token.
 */
export function MemberLoginForm({ requestCode, verifyCode, siteKey, notice }: Props) {
  const [round, setRound] = useState(0);
  const [email, setEmail] = useState("");
  return (
    <LoginRound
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

function LoginRound({ requestCode, verifyCode, siteKey, notice, startEmail, onNewCode }: Props & { startEmail: string; onNewCode: (email: string) => void }) {
  const [sent, runRequest, requesting] = useActionState(requestCode, MEMBER_LOGIN_IDLE);
  const [checked, runVerify, verifying] = useActionState(verifyCode, MEMBER_LOGIN_IDLE);
  const formRef = useRef<HTMLFormElement>(null);
  const turnstile = useRef<TurnstileHandle>(null);

  // A token works once: after any error, fetch a new one.
  useEffect(() => {
    if (sent.status === "error") turnstile.current?.reset();
  }, [sent]);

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
            {verifying ? "Checking..." : "Sign in"}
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
    <form ref={formRef} action={runRequest} aria-label="Get a sign-in code" className="space-y-6" noValidate>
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
      <Turnstile ref={turnstile} siteKey={siteKey} action="member_login" formRef={formRef} />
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
