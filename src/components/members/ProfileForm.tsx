"use client";

import { useEffect, useRef } from "react";
import { CountedTextArea } from "@/components/admin/CountedTextArea";
import { Input, Notice, Switch, cardClass } from "@/components/admin/ui";
import { useAdminForm } from "@/components/admin/useAdminForm";
import { buttonClasses } from "@/components/ui/Button";
import type { AdminActionState } from "@/lib/admin/action-state";
import { MEMBER_BIO_MAX, type MemberProfile } from "@/lib/members/types";

type Action = (prev: AdminActionState, fd: FormData) => Promise<AdminActionState>;

const SWITCHES = [
  {
    name: "consent_profile",
    key: "consentProfile",
    label: "Show my profile",
    explanation: "Your name, role and the text about you can appear on the club website. When this is off, nothing about you is shown, even if the switches below are on.",
  },
  {
    name: "consent_photo",
    key: "consentPhoto",
    label: "Show my photo",
    explanation: "Your photo can appear next to your name.",
  },
  {
    name: "consent_phone",
    key: "consentPhone",
    label: "Show my phone",
    explanation: "Anyone visiting the website can see and call this number.",
  },
  {
    name: "consent_email",
    key: "consentEmail",
    label: "Show my email",
    explanation: "Anyone visiting the website can see this email address.",
  },
] as const;

/**
 * My profile. Name, phone and email are shown read only (ExCom changes them).
 * The member edits the text about them and the four switches; the server
 * reads only those fields.
 */
export function ProfileForm({ profile, action }: { profile: MemberProfile; action: Action }) {
  const { state, pending, onSubmit } = useAdminForm(action);
  const noticeRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (state.status !== "idle") noticeRef.current?.focus();
  }, [state]);

  return (
    <form onSubmit={onSubmit} aria-label="My profile" className="space-y-8" noValidate>
      <div ref={noticeRef} tabIndex={-1}>
        {state.status === "error" && <Notice tone="error">{state.message}</Notice>}
        {state.status === "ok" && <Notice tone="ok">{state.message}</Notice>}
      </div>

      <section aria-labelledby="m-details" className={`${cardClass} space-y-5`}>
        <h2 id="m-details" className="text-h3 font-semibold text-loyal-blue">
          Your details
        </h2>
        <Input id="m-name" name="full_name_display" label="Full name" defaultValue={profile.fullName} readOnly />
        <Input id="m-phone" name="phone_display" type="tel" label="Phone on file" defaultValue={profile.phone ?? "Not on file"} readOnly />
        <Input id="m-email" name="email_display" type="text" label="Email on file" defaultValue={profile.email ?? "Not on file"} readOnly />
        <p className="text-small text-ink-soft">Ask ExCom to change these.</p>
        <CountedTextArea id="m-bio" name="bio" label="About me" optional max={MEMBER_BIO_MAX} defaultValue={profile.bio} error={state.fieldErrors.bio} rows={5} hint="A few lines about you. It shows on the website only when “Show my profile” is on." />
      </section>

      <section aria-labelledby="m-consent" className={`${cardClass} space-y-4`}>
        <h2 id="m-consent" className="text-h3 font-semibold text-loyal-blue">
          What the website may show
        </h2>
        <p className="text-small text-ink-soft">Everything starts off. Turn on only what you are happy for anyone to see.</p>
        {SWITCHES.map((c) => (
          <Switch
            key={c.name}
            id={`m-${c.name}`}
            name={c.name}
            label={c.label}
            explanation={c.name === "consent_photo" && !profile.hasPhoto ? `${c.explanation} The club has no photo of you on file yet.` : c.explanation}
            defaultChecked={profile[c.key]}
          />
        ))}
      </section>

      <button type="submit" disabled={pending} className={buttonClasses("primary", "w-full sm:w-auto")}>
        {pending ? "Saving..." : "Save my profile"}
      </button>
    </form>
  );
}
