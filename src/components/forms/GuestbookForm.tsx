"use client";

import Link from "next/link";
import { startTransition, useActionState, useEffect, useRef, useState, type FormEvent } from "react";
import {
  checkGuestbookEntry,
  GUESTBOOK_LIMITS,
  RELATION_OPTIONS,
  type GuestbookField,
  type GuestbookFormState,
} from "@/lib/forms/celebration-fields";
import { HONEYPOT_FIELD, MESSAGES, type FieldErrors } from "@/lib/forms/fields";
import { whatsappUrl } from "@/lib/links";
import { FormAlert, Honeypot, SelectField, SubmitButton, TextAreaField, TextField } from "./Fields";
import { useEditedFields } from "./useEditedFields";
import { FormPanel, thanksHeadingProps, type FormFrame } from "./FormPanel";
import { Turnstile, type TurnstileHandle } from "./Turnstile";

export type GuestbookFormProps = {
  action: (state: GuestbookFormState, formData: FormData) => Promise<GuestbookFormState>;
  siteKey: string;
  /** Heading above the form, hidden after a successful send. */
  frame: FormFrame;
  whatsappDigits: string;
};

const FIELD_ORDER: GuestbookField[] = ["display_name", "relation", "message"];
const FIELD_INPUT: Record<GuestbookField, string> = {
  display_name: "wish-name",
  relation: "wish-relation",
  message: "wish-message",
};

function focusFirstError(form: HTMLFormElement | null, errors: FieldErrors<GuestbookField>) {
  const first = FIELD_ORDER.find((f) => errors[f]);
  if (form && first) form.querySelector<HTMLElement>(`#${FIELD_INPUT[first]}`)?.focus();
}

export function GuestbookForm({ action, siteKey, frame, whatsappDigits }: GuestbookFormProps) {
  const [state, dispatch, pending] = useActionState(action, { status: "idle" });
  const [clientErrors, setClientErrors] = useState<FieldErrors<GuestbookField> | null>(null);
  const [notReady, setNotReady] = useState(false);
  const [count, setCount] = useState(0);
  const formRef = useRef<HTMLFormElement>(null);
  const turnstile = useRef<TurnstileHandle>(null);
  const thanksRef = useRef<HTMLDivElement>(null);

  // A field's error goes away as soon as the visitor edits it.
  const edits = useEditedFields<GuestbookField>();
  const errors: FieldErrors<GuestbookField> = edits.visible(clientErrors ?? (state.status === "error" ? state.fieldErrors : {}));

  useEffect(() => {
    if (state.status === "success") thanksRef.current?.focus();
    if (state.status === "error") {
      turnstile.current?.reset();
      focusFirstError(formRef.current, state.fieldErrors);
    }
  }, [state]);

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    edits.reset();
    if (pending) return;
    const formData = new FormData(event.currentTarget);
    const raw = Object.fromEntries([...formData.entries()].map(([k, v]) => [k, String(v)]));
    const checked = checkGuestbookEntry(raw);
    if (!checked.ok) {
      setNotReady(false);
      setClientErrors(checked.errors);
      focusFirstError(formRef.current, checked.errors);
      return;
    }
    setClientErrors(null);
    if (!turnstile.current?.hasToken()) {
      setNotReady(true);
      return;
    }
    setNotReady(false);
    startTransition(() => dispatch(formData));
  }

  if (state.status === "success") {
    return (
      <FormPanel {...frame} done>
        <div ref={thanksRef} role="status" tabIndex={-1} className="space-y-3">
          <h2 {...thanksHeadingProps(frame)}>
            Thank you, {state.firstName}. Your wish will appear here once a club admin approves it.
          </h2>
        </div>
      </FormPanel>
    );
  }

  const formMessage = notReady ? MESSAGES.turnstileNotReady : clientErrors ? MESSAGES.fixErrors : state.status === "error" ? state.message : null;
  const over = count - GUESTBOOK_LIMITS.message;

  return (
    <FormPanel {...frame}>
      <form ref={formRef} aria-label="Leave a wish" noValidate onSubmit={onSubmit} onChange={edits.onEdit} className="relative space-y-6">
        {formMessage && (
          <FormAlert message={formMessage}>
            {formMessage === MESSAGES.generic && (
              <a
                className="mt-2 inline-flex min-h-11 items-center font-semibold text-loyal-blue underline underline-offset-4"
                href={whatsappUrl(whatsappDigits, "Hi, I would like to send the club a wish for the 100th Milestone Meeting.")}
              >
                Message us on WhatsApp
              </a>
            )}
          </FormAlert>
        )}
        <TextField id="wish-name" name="display_name" label="Your name" autoComplete="name" error={errors.display_name} />
        <SelectField id="wish-relation" name="relation" label="You are" options={RELATION_OPTIONS} optional error={errors.relation} />
        <TextAreaField
          id="wish-message"
          name="message"
          label="Your wish"
          error={errors.message}
          counterId="wish-message-count"
          onInput={setCount}
          counter={
            <p id="wish-message-count" className={`mt-2 text-small ${over > 0 ? "font-semibold text-true-maroon" : "text-ink-soft"}`}>
              {count} of {GUESTBOOK_LIMITS.message} characters
              {over > 0 && `. Please remove ${over}.`}
            </p>
          }
        />
        <p className="text-small text-ink-soft">
          We ask for your name, your wish and, if you like, how you know the club. Never a phone number or email.{" "}
          <Link href="/privacy" className="font-semibold text-loyal-blue underline underline-offset-4 hover:no-underline">
            Read our privacy note
          </Link>
          .
        </p>
        <Honeypot name={HONEYPOT_FIELD} />
        <Turnstile ref={turnstile} siteKey={siteKey} action="guestbook" formRef={formRef} />
        <SubmitButton pending={pending}>Send my wish</SubmitButton>
      </form>
    </FormPanel>
  );
}
