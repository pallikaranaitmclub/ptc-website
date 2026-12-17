"use client";

import Link from "next/link";
import { startTransition, useActionState, useEffect, useRef, useState, useSyncExternalStore, type FormEvent } from "react";
import { buttonClasses, ChatIcon } from "@/components/ui/Button";
import {
  checkGuestRegistration,
  HEARD_FROM_OPTIONS,
  HONEYPOT_FIELD,
  INVITE_FIELD,
  MESSAGES,
  type FieldErrors,
  type GuestField,
  type GuestFormState,
} from "@/lib/forms/fields";
import { formatCalendarDate } from "@/lib/datetime";
import { whatsappUrl } from "@/lib/links";
import { upcomingSundays } from "@/lib/forms/visit-dates";
import { inviteParams, inviteVisitDate, type InviteMeeting } from "@/lib/guests/invite";
import { CheckboxField, FormAlert, Honeypot, RadioGroup, SelectField, SubmitButton, TextField } from "./Fields";
import { useEditedFields } from "./useEditedFields";
import { FormPanel, thanksHeadingProps, type FormFrame } from "./FormPanel";
import { Turnstile, type TurnstileHandle } from "./Turnstile";

export type VisitFormProps = {
  action: (state: GuestFormState, formData: FormData) => Promise<GuestFormState>;
  siteKey: string;
  /** Heading and intro above the form, hidden after a successful send. */
  frame: FormFrame;
  /** Sundays computed on the server; the browser refreshes them with its own clock. */
  initialDates: string[];
  /** Published meetings, for an invite link's m (/visit?m=106&by=...): it picks that meeting's Sunday. */
  meetings?: InviteMeeting[];
  club: {
    name: string;
    startTime: string;
    endTime: string;
    arriveBy: string;
    timeZoneLabel: string;
    venueName: string;
    address: string;
    whatsappDigits: string;
  };
};

const FIELD_ORDER: GuestField[] = ["full_name", "phone", "email", "visit_date", "heard_from", "consent"];
const FIELD_INPUT: Record<GuestField, string> = {
  full_name: "visit-name",
  phone: "visit-phone",
  email: "visit-email",
  visit_date: "visit_date",
  heard_from: "visit-heard",
  consent: "visit-consent",
};

const noop = () => () => {};

function focusFirstError(form: HTMLFormElement | null, errors: FieldErrors<GuestField>) {
  const first = FIELD_ORDER.find((f) => errors[f]);
  if (!form || !first) return;
  const el =
    first === "visit_date"
      ? form.querySelector<HTMLInputElement>('input[name="visit_date"]:checked, input[name="visit_date"]')
      : form.querySelector<HTMLElement>(`#${FIELD_INPUT[first]}`);
  el?.focus();
}

export function VisitForm({ action, siteKey, frame, initialDates, meetings = [], club }: VisitFormProps) {
  const [state, dispatch, pending] = useActionState(action, { status: "idle" });
  const [clientErrors, setClientErrors] = useState<FieldErrors<GuestField> | null>(null);
  const [notReady, setNotReady] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);
  const turnstile = useRef<TurnstileHandle>(null);
  const thanksRef = useRef<HTMLDivElement>(null);

  // The server's list can be up to an hour old; the browser knows the time now.
  const datesKey = useSyncExternalStore(
    noop,
    () => upcomingSundays(new Date(), club.startTime).join(","),
    () => initialDates.join(","),
  );
  const dates = datesKey.split(",");

  // An invite link: m picks its meeting's Sunday (only a published upcoming one the form offers); by goes with the form.
  const search = useSyncExternalStore(noop, () => window.location.search, () => "");
  const invite = inviteParams(search);
  const inviteDate = invite.m ? inviteVisitDate(invite.m, meetings, dates, new Date()) : null;

  // A field's error goes away as soon as the visitor edits it.
  const edits = useEditedFields<GuestField>();
  const errors: FieldErrors<GuestField> = edits.visible(clientErrors ?? (state.status === "error" ? state.fieldErrors : {}));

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
    const checked = checkGuestRegistration(raw, dates);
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
    const dateLabel = formatCalendarDate(state.visitDate);
    const message = `Hi, I have registered to visit ${club.name} as a guest on ${dateLabel}.`;
    return (
      <FormPanel {...frame} done>
        <div ref={thanksRef} role="status" tabIndex={-1} className="space-y-4">
          <h2 {...thanksHeadingProps(frame)}>Thank you, {state.firstName}.</h2>
          <p>We look forward to seeing you on {dateLabel}.</p>
          <p>
            The meeting runs {club.startTime} to {club.endTime} ({club.timeZoneLabel}). Please arrive by {club.arriveBy} at{" "}
            {club.venueName}, {club.address}.
          </p>
          <div className="flex flex-col gap-3 pt-2 sm:flex-row sm:flex-wrap sm:items-center">
            <a href={whatsappUrl(club.whatsappDigits, message)} className={buttonClasses("secondary")}>
              <ChatIcon />
              Chat with us on WhatsApp
            </a>
            <a
              href={`/visit/calendar?date=${state.visitDate}`}
              download={`ptc-visit-${state.visitDate}.ics`}
              className="inline-flex min-h-12 items-center gap-2 px-2 font-semibold text-loyal-blue underline underline-offset-4 hover:no-underline"
            >
              <CalendarIcon />
              Add to calendar
            </a>
          </div>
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

  return (
    <FormPanel {...frame}>
      <form ref={formRef} aria-label="Guest registration" noValidate onSubmit={onSubmit} onChange={edits.onEdit} className="relative space-y-6">
        {formMessage && (
          <FormAlert message={formMessage}>
            {formMessage === MESSAGES.generic && (
              <a
                className="mt-2 inline-flex min-h-11 items-center font-semibold text-loyal-blue underline underline-offset-4"
                href={whatsappUrl(club.whatsappDigits, `Hi, I would like to visit ${club.name} as a guest.`)}
              >
                Message us on WhatsApp
              </a>
            )}
          </FormAlert>
        )}
        <TextField id="visit-name" name="full_name" label="Full name" autoComplete="name" error={errors.full_name} />
        <TextField
          id="visit-phone"
          name="phone"
          label="Mobile number"
          type="tel"
          inputMode="tel"
          autoComplete="tel"
          hint="An Indian mobile number. We use it to welcome you on WhatsApp."
          error={errors.phone}
        />
        <TextField id="visit-email" name="email" label="Email" type="email" inputMode="email" autoComplete="email" optional error={errors.email} />
        <RadioGroup
          key={`${datesKey}|${inviteDate ?? ""}`}
          name="visit_date"
          legend="Which Sunday would you like to come?"
          options={dates.map((d) => ({ value: d, label: formatCalendarDate(d) }))}
          defaultValue={inviteDate ?? dates[0]}
          error={errors.visit_date}
        />
        <SelectField id="visit-heard" name="heard_from" label="How did you hear about us?" options={HEARD_FROM_OPTIONS} optional error={errors.heard_from} />
        <CheckboxField id="visit-consent" name="consent" error={errors.consent}>
          I agree that the club may contact me about my visit.{" "}
          <Link href="/privacy" className="font-semibold text-loyal-blue underline underline-offset-4 hover:no-underline">
            See how we use your details.
          </Link>
        </CheckboxField>
        <CheckboxField id="visit-optin" name="email_opt_in" optional>
          Email me about future meetings{" "}
          <span className="text-ink-soft">(optional: a thank-you after your visit and an invitation to come again; every email has a stop link)</span>
        </CheckboxField>
        <input type="hidden" name={INVITE_FIELD} value={invite.by ?? ""} />
        <Honeypot name={HONEYPOT_FIELD} />
        <Turnstile ref={turnstile} siteKey={siteKey} action="visit" formRef={formRef} />
        <SubmitButton pending={pending}>Register my visit</SubmitButton>
      </form>
    </FormPanel>
  );
}

function CalendarIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2">
      <rect x="3.5" y="5" width="17" height="15" rx="2" />
      <path d="M3.5 10h17M8 3v4M16 3v4" />
    </svg>
  );
}
