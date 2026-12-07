"use client";

import Link from "next/link";
import { startTransition, useActionState, useEffect, useRef, useState, type FormEvent } from "react";
import { buttonClasses, ChatIcon } from "@/components/ui/Button";
import {
  ATTENDEE_TYPES,
  checkRsvp,
  PARTY_SIZE,
  rsvpThanks,
  type RsvpField,
  type RsvpFormState,
} from "@/lib/forms/celebration-fields";
import { HONEYPOT_FIELD, MESSAGES, type FieldErrors } from "@/lib/forms/fields";
import { whatsappUrl } from "@/lib/links";
import { CalendarIcon } from "@/components/celebration/icons";
import { CheckboxField, FormAlert, Honeypot, RadioGroup, SelectField, SubmitButton, TextField } from "./Fields";
import { useEditedFields } from "./useEditedFields";
import { FormPanel, thanksHeadingProps, type FormFrame } from "./FormPanel";
import { Turnstile, type TurnstileHandle } from "./Turnstile";

export type RsvpFormProps = {
  action: (state: RsvpFormState, formData: FormData) => Promise<RsvpFormState>;
  siteKey: string;
  /** Heading and intro above the form, hidden after a successful send. */
  frame: FormFrame;
  meeting: {
    title: string;
    dateLabel: string;
    timeLabel: string;
    venue: string;
    calendarHref: string;
  };
  contact: { name: string; whatsappDigits: string };
};

const FIELD_ORDER: RsvpField[] = ["full_name", "phone", "email", "attendee_type", "party_size", "consent"];
const FIELD_INPUT: Record<RsvpField, string> = {
  full_name: "#rsvp-name",
  phone: "#rsvp-phone",
  email: "#rsvp-email",
  attendee_type: 'input[name="attendee_type"]',
  party_size: "#rsvp-party",
  consent: "#rsvp-consent",
};
const PARTY_OPTIONS = Array.from({ length: PARTY_SIZE.max - PARTY_SIZE.min + 1 }, (_, i) => String(PARTY_SIZE.min + i));

function focusFirstError(form: HTMLFormElement | null, errors: FieldErrors<RsvpField>) {
  const first = FIELD_ORDER.find((f) => errors[f]);
  if (form && first) form.querySelector<HTMLElement>(FIELD_INPUT[first])?.focus();
}

export function RsvpForm({ action, siteKey, frame, meeting, contact }: RsvpFormProps) {
  const [state, dispatch, pending] = useActionState(action, { status: "idle" });
  const [clientErrors, setClientErrors] = useState<FieldErrors<RsvpField> | null>(null);
  const [notReady, setNotReady] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);
  const turnstile = useRef<TurnstileHandle>(null);
  const thanksRef = useRef<HTMLDivElement>(null);

  // A field's error goes away as soon as the visitor edits it.
  const edits = useEditedFields<RsvpField>();
  const errors: FieldErrors<RsvpField> = edits.visible(clientErrors ?? (state.status === "error" ? state.fieldErrors : {}));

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
    const checked = checkRsvp(raw);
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
    const places = `${state.partySize} ${state.partySize === 1 ? "place" : "places"}`;
    const message = `Hi, I have saved ${places} for the ${meeting.title} on ${meeting.dateLabel}.`;
    return (
      <FormPanel {...frame} done>
        <div ref={thanksRef} role="status" tabIndex={-1} className="space-y-4">
          <h2 {...thanksHeadingProps(frame)}>{rsvpThanks(state.firstName, state.partySize, meeting.title)}</h2>
          <p>
            See you on {meeting.dateLabel}, {meeting.timeLabel}, at {meeting.venue}.
          </p>
          <div className="flex flex-col gap-3 pt-2 sm:flex-row sm:flex-wrap sm:items-center">
            <a href={meeting.calendarHref} download="ptc-100th-milestone-meeting.ics" className={buttonClasses("primary")}>
              <CalendarIcon />
              Add to calendar
            </a>
            <a href={whatsappUrl(contact.whatsappDigits, message)} className={buttonClasses("secondary")}>
              <ChatIcon />
              Chat on WhatsApp
            </a>
          </div>
        </div>
      </FormPanel>
    );
  }

  const formMessage = notReady ? MESSAGES.turnstileNotReady : clientErrors ? MESSAGES.fixErrors : state.status === "error" ? state.message : null;

  return (
    <FormPanel {...frame}>
      <form ref={formRef} aria-label="RSVP" noValidate onSubmit={onSubmit} onChange={edits.onEdit} className="relative space-y-6">
        {formMessage && (
          <FormAlert message={formMessage}>
            {formMessage === MESSAGES.generic && (
              <a
                className="mt-2 inline-flex min-h-11 items-center font-semibold text-loyal-blue underline underline-offset-4"
                href={whatsappUrl(contact.whatsappDigits, `Hi, I would like to come to the ${meeting.title}.`)}
              >
                Message us on WhatsApp
              </a>
            )}
          </FormAlert>
        )}
        <TextField id="rsvp-name" name="full_name" label="Full name" autoComplete="name" error={errors.full_name} />
        <TextField
          id="rsvp-phone"
          name="phone"
          label="Mobile number"
          type="tel"
          inputMode="tel"
          autoComplete="tel"
          hint="An Indian mobile number, in case we need to reach you about the meeting."
          error={errors.phone}
        />
        <TextField id="rsvp-email" name="email" label="Email" type="email" inputMode="email" autoComplete="email" optional error={errors.email} />
        <RadioGroup name="attendee_type" legend="I am" options={ATTENDEE_TYPES} error={errors.attendee_type} />
        <SelectField
          id="rsvp-party"
          name="party_size"
          label="Number attending, including you"
          options={PARTY_OPTIONS}
          defaultValue="1"
          error={errors.party_size}
        />
        <CheckboxField id="rsvp-consent" name="consent" error={errors.consent}>
          I agree that the club may contact me about this meeting.{" "}
          <Link href="/privacy" className="font-semibold text-loyal-blue underline underline-offset-4 hover:no-underline">
            See how we use your details.
          </Link>
        </CheckboxField>
        <Honeypot name={HONEYPOT_FIELD} />
        <Turnstile ref={turnstile} siteKey={siteKey} action="rsvp" formRef={formRef} />
        <SubmitButton pending={pending}>Send my RSVP</SubmitButton>
      </form>
    </FormPanel>
  );
}
