"use client";

import Link from "next/link";
import { startTransition, useActionState, useEffect, useRef, useState, type FormEvent } from "react";
import {
  checkContactMessage,
  HONEYPOT_FIELD,
  LIMITS,
  MESSAGES,
  type ContactField,
  type ContactFormState,
  type FieldErrors,
} from "@/lib/forms/fields";
import { whatsappUrl } from "@/lib/links";
import { CheckboxField, ErrorIcon, FormAlert, Honeypot, SubmitButton, TextAreaField, TextField } from "./Fields";
import { useEditedFields } from "./useEditedFields";
import { FormPanel, thanksHeadingProps, type FormFrame } from "./FormPanel";
import { Turnstile, type TurnstileHandle } from "./Turnstile";

export type ContactFormProps = {
  action: (state: ContactFormState, formData: FormData) => Promise<ContactFormState>;
  siteKey: string;
  /** Heading above the form, hidden after a successful send. */
  frame: FormFrame;
  contactName: string;
  whatsappDigits: string;
  whatsappMessage: string;
};

const FIELD_ORDER: ContactField[] = ["full_name", "phone_or_email", "phone", "email", "message", "consent"];
const FIELD_INPUT: Record<ContactField, string> = {
  full_name: "contact-name",
  phone_or_email: "contact-phone",
  phone: "contact-phone",
  email: "contact-email",
  message: "contact-message",
  consent: "contact-consent",
};

/** Giving a phone number or an email answers the either-or rule. */
const CONTACT_EDITS = { phone: ["phone_or_email"], email: ["phone_or_email"] } as const;

function focusFirstError(form: HTMLFormElement | null, errors: FieldErrors<ContactField>) {
  const first = FIELD_ORDER.find((f) => errors[f]);
  if (form && first) form.querySelector<HTMLElement>(`#${FIELD_INPUT[first]}`)?.focus();
}

export function ContactForm({ action, siteKey, frame, contactName, whatsappDigits, whatsappMessage }: ContactFormProps) {
  const [state, dispatch, pending] = useActionState(action, { status: "idle" });
  const [clientErrors, setClientErrors] = useState<FieldErrors<ContactField> | null>(null);
  const [notReady, setNotReady] = useState(false);
  const [count, setCount] = useState(0);
  const formRef = useRef<HTMLFormElement>(null);
  const turnstile = useRef<TurnstileHandle>(null);
  const thanksRef = useRef<HTMLDivElement>(null);

  // A field's error goes away as soon as the visitor edits it.
  const edits = useEditedFields<ContactField>(CONTACT_EDITS);
  const errors: FieldErrors<ContactField> = edits.visible(clientErrors ?? (state.status === "error" ? state.fieldErrors : {}));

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
    const checked = checkContactMessage(raw);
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
        <div ref={thanksRef} role="status" tabIndex={-1}>
          <h2 {...thanksHeadingProps(frame)}>Thank you. {contactName} will get back to you soon.</h2>
        </div>
      </FormPanel>
    );
  }

  const formMessage = notReady
    ? MESSAGES.turnstileNotReady
    : clientErrors
      ? MESSAGES.fixErrors
      : state.status === "error"
        ? state.message
        : null;
  const over = count - LIMITS.message;
  const ruleError = errors.phone_or_email;

  return (
    <FormPanel {...frame}>
      <form ref={formRef} aria-label="Contact message" noValidate onSubmit={onSubmit} onChange={edits.onEdit} className="relative space-y-6">
        {formMessage && (
          <FormAlert message={formMessage}>
            {formMessage === MESSAGES.generic && (
              <a
                className="mt-2 inline-flex min-h-11 items-center font-semibold text-loyal-blue underline underline-offset-4"
                href={whatsappUrl(whatsappDigits, whatsappMessage)}
              >
                Message us on WhatsApp
              </a>
            )}
          </FormAlert>
        )}
        <TextField id="contact-name" name="full_name" label="Your name" autoComplete="name" error={errors.full_name} />
        <div className="space-y-6">
          <p id="contact-rule" className={ruleError ? "flex gap-2 font-semibold text-true-maroon" : "text-ink-soft"}>
            {ruleError && <ErrorIcon />}
            <span>
              {ruleError ? <span className="sr-only">Error: </span> : null}
              {ruleError ?? "Give us a mobile number or an email, or both, so we can reply."}
            </span>
          </p>
          <TextField
            id="contact-phone"
            name="phone"
            label="Mobile number"
            type="tel"
            inputMode="tel"
            autoComplete="tel"
            ruleBound
            describedByExtra="contact-rule"
            invalid={Boolean(ruleError)}
            error={errors.phone}
          />
          <TextField
            id="contact-email"
            name="email"
            label="Email"
            type="email"
            inputMode="email"
            autoComplete="email"
            ruleBound
            describedByExtra="contact-rule"
            invalid={Boolean(ruleError)}
            error={errors.email}
          />
        </div>
        <TextAreaField
          id="contact-message"
          name="message"
          label="Message"
          error={errors.message}
          counterId="contact-message-count"
          onInput={setCount}
          counter={
            <p id="contact-message-count" className={`mt-2 text-small ${over > 0 ? "font-semibold text-true-maroon" : "text-ink-soft"}`}>
              {count} of {LIMITS.message} characters
              {over > 0 && `. Please remove ${over}.`}
            </p>
          }
        />
        <CheckboxField id="contact-consent" name="consent" error={errors.consent}>
          I agree that the club may contact me about my message.{" "}
          <Link href="/privacy" className="font-semibold text-loyal-blue underline underline-offset-4 hover:no-underline">
            See how we use your details.
          </Link>
        </CheckboxField>
        <Honeypot name={HONEYPOT_FIELD} />
        <Turnstile ref={turnstile} siteKey={siteKey} action="contact" formRef={formRef} />
        <SubmitButton pending={pending}>Send message</SubmitButton>
      </form>
    </FormPanel>
  );
}
