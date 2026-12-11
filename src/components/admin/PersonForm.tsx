"use client";

import { useEffect, useRef } from "react";
import type { AdminActionState } from "@/lib/admin/action-state";
import type { Person } from "@/lib/admin/types";
import { PERSON_KINDS } from "@/lib/admin/validate";
import { buttonClasses } from "@/components/ui/Button";
import { Choice, Input, Notice, Switch, TextArea, cardClass } from "./ui";
import { useAdminForm } from "./useAdminForm";

type Action = (prev: AdminActionState, fd: FormData) => Promise<AdminActionState>;

export const CONSENT_SWITCHES = [
  {
    name: "consent_profile",
    key: "consentProfile",
    label: "Show this person on the website",
    explanation: "Their name, role and bio can appear on public pages. When this is off, nothing about them is shown, even if the switches below are on.",
  },
  {
    name: "consent_photo",
    key: "consentPhoto",
    label: "Show their photo",
    explanation: "Their photo can appear next to their name.",
  },
  {
    name: "consent_phone",
    key: "consentPhone",
    label: "Show their phone number",
    explanation: "Anyone visiting the website can see and call this number.",
  },
  {
    name: "consent_email",
    key: "consentEmail",
    label: "Show their email",
    explanation: "Anyone visiting the website can see this email address.",
  },
] as const;

export function PersonForm({ person, action }: { person: Person | null; action: Action }) {
  const { state, pending, onSubmit } = useAdminForm(action);
  const errorRef = useRef<HTMLDivElement>(null);
  const e = state.fieldErrors;
  useEffect(() => {
    if (state.status === "error") errorRef.current?.focus();
  }, [state]);

  return (
    <form onSubmit={onSubmit} aria-label={person ? "Edit person" : "Add a person"} className="space-y-8" noValidate>
      <div ref={errorRef} tabIndex={-1}>
        {state.status === "error" && <Notice tone="error">{state.message}</Notice>}
      </div>
      {person && <input type="hidden" name="id" value={person.id} />}
      <section aria-labelledby="p-details" className={`${cardClass} space-y-5`}>
        <h2 id="p-details" className="text-h3 font-semibold text-loyal-blue">
          Details
        </h2>
        <Input id="p-name" name="full_name" label="Full name" defaultValue={person?.fullName} error={e.full_name} autoComplete="off" />
        <Choice name="kind" legend="This person is a" options={PERSON_KINDS} defaultValue={person?.kind ?? "member"} error={e.kind} />
        <TextArea id="p-bio" name="bio" label="Short bio" optional defaultValue={person?.bio} error={e.bio} rows={4} />
        <Input id="p-phone" name="phone" type="tel" inputMode="tel" label="Phone" optional defaultValue={person?.phone} error={e.phone} autoComplete="off" />
        <Input id="p-email" name="email" type="email" inputMode="email" label="Email" optional defaultValue={person?.email} error={e.email} autoComplete="off" />
        <Input
          id="p-t360-name"
          name="t360_name"
          label="Name in T360"
          optional
          defaultValue={person?.t360Name}
          error={e.t360_name}
          autoComplete="off"
          hint="Write it as T360 shows this person's name. The next T360 update links their role bookings to them; capital letters and extra spaces do not matter. Only admins see it."
        />
        {person?.photoPath && (
          <Input id="p-photo" name="photo_path_display" label="Photo file" defaultValue={person.photoPath} readOnly hint="Photos are managed with the gallery, which comes later." />
        )}
      </section>

      <section aria-labelledby="p-consent" className={`${cardClass} space-y-4`}>
        <h2 id="p-consent" className="text-h3 font-semibold text-loyal-blue">
          What the website may show
        </h2>
        <p className="text-small text-ink-soft">
          Turn a switch on only after the person has said yes. Everything starts off. Phone and email stay private unless you turn them on here.
        </p>
        {CONSENT_SWITCHES.map((c) => (
          <Switch key={c.name} id={`p-${c.name}`} name={c.name} label={c.label} explanation={c.explanation} defaultChecked={person ? person[c.key] : false} />
        ))}
      </section>

      <button type="submit" disabled={pending} className={buttonClasses("primary", "w-full sm:w-auto")}>
        {pending ? "Saving..." : person ? "Save changes" : "Add this person"}
      </button>
    </form>
  );
}
