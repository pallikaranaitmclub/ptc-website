"use client";

import { startTransition, useActionState, useEffect, useRef, useState, type FormEvent } from "react";
import { IDLE, type AdminActionState } from "@/lib/admin/action-state";
import { personPhotoNote } from "@/lib/admin/media-forms";
import type { Person } from "@/lib/admin/types";
import { PERSON_KINDS } from "@/lib/admin/validate";
import { portraitClass } from "@/components/club/styles";
import { buttonClasses } from "@/components/ui/Button";
import { MEDIA_LIMITS, PERSON_PHOTO_INPUT_TYPES, checkPersonPhotoFile } from "@/lib/media/files";
import { resizePhoto } from "@/lib/media/resize";
import { Choice, FileField, Input, Notice, Switch, TextArea, cardClass } from "./ui";
import { uploadFile } from "./upload";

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

/** The photo the admin chose, if any. A browser sends an unnamed empty file when none is chosen; an empty file with a name is a choice (and gets the empty-file message). */
export function chosenPhoto(value: FormDataEntryValue | null | undefined): File | null {
  return value instanceof File && value.name !== "" ? value : null;
}

/** Checks a chosen photo at once, so a wrong file is explained before Save. */
export async function photoProblem(file: File): Promise<string | null> {
  return checkPersonPhotoFile(file, new Uint8Array(await file.slice(0, 16).arrayBuffer()));
}

/**
 * Add or edit a person. On an existing person the Photo section adds,
 * replaces or removes their photo: the browser checks the file (JPG, PNG or
 * WebP, up to 10 MB), makes it smaller (800px on the long side, re-encoded
 * like gallery photos) and uploads it to private-media before Save; the
 * server then moves it as the consent switches say. photoUrl is a short-lived
 * signed link for the admin preview, whichever bucket the file is in.
 */
export function PersonForm({ person, action, photoUrl = null }: { person: Person | null; action: Action; photoUrl?: string | null }) {
  const [state, run, pending] = useActionState(action, IDLE);
  const [busy, setBusy] = useState<string | null>(null);
  const [local, setLocal] = useState<Record<string, string>>({});
  const errorRef = useRef<HTMLDivElement>(null);
  const e = { ...state.fieldErrors, ...local };
  const working = pending || busy !== null;
  useEffect(() => {
    if (state.status === "error") errorRef.current?.focus();
  }, [state]);

  async function onPhotoChosen(event: FormEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0];
    const problem = file ? await photoProblem(file) : null;
    setLocal(problem ? { photo: problem } : {});
  }

  /** Shows a photo problem on the field and moves focus to the message at the top. */
  function showPhotoProblem(message: string) {
    setLocal({ photo: message });
    errorRef.current?.focus();
  }

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fd = new FormData(event.currentTarget);
    const file = chosenPhoto(fd.get("photo_file"));
    fd.delete("photo_file");
    setLocal({});
    if (file) {
      // Nothing is uploaded unless the file passes the checks.
      const problem = await photoProblem(file);
      if (problem) return showPhotoProblem(problem);
      try {
        setBusy("Making the photo smaller");
        const resized = await resizePhoto(file, { maxEdge: MEDIA_LIMITS.personPhotoMaxEdge });
        if (!resized.ok) return showPhotoProblem(resized.message);
        setBusy("Uploading the photo");
        const sent = await uploadFile(resized.blob, resized.contentType, "person_photo", 0);
        if (!sent.ok) return showPhotoProblem(sent.message);
        fd.set("photo_name", sent.name);
      } finally {
        setBusy(null);
      }
    }
    startTransition(() => run(fd));
  }

  const hasLocal = Object.keys(local).length > 0;
  const note = person ? personPhotoNote(person) : null;
  return (
    <form onSubmit={onSubmit} aria-label={person ? "Edit person" : "Add a person"} className="space-y-8" noValidate>
      <div ref={errorRef} tabIndex={-1}>
        {(state.status === "error" || hasLocal) && <Notice tone="error">{hasLocal ? "Please fix the marked fields and try again." : state.message}</Notice>}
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
      </section>

      {person && (
        <section aria-labelledby="p-photo-title" className={`${cardClass} space-y-5`}>
          <h2 id="p-photo-title" className="text-h3 font-semibold text-loyal-blue">
            Photo
          </h2>
          {person.photoPath && (
            <div className="flex items-center gap-4">
              {photoUrl ? (
                // A short-lived signed link to a possibly private file: never through the image optimizer.
                // Cropped as the website shows it.
                // eslint-disable-next-line @next/next/no-img-element
                <img src={photoUrl} alt={`Current photo of ${person.fullName}`} width={96} height={96} className={`size-24 ${portraitClass}`} data-testid="person-photo" />
              ) : (
                <p className="text-small text-ink-soft">The photo file could not be shown. Replace or remove it.</p>
              )}
              {note && (
                <p className="text-small font-semibold text-true-maroon" data-testid="person-photo-note">
                  {note}
                </p>
              )}
            </div>
          )}
          <FileField
            id="p-photo"
            name="photo_file"
            accept={PERSON_PHOTO_INPUT_TYPES.join(",")}
            label={person.photoPath ? "Replace photo" : "Add photo"}
            optional
            hint="A JPG, PNG or WebP photo, up to 10 MB. It is made smaller before upload. The website shows it in a circle."
            error={e.photo}
            onChange={onPhotoChosen}
          />
          {person.photoPath && (
            <Switch id="p-remove-photo" name="remove_photo" label="Remove photo" explanation="The photo is deleted when you save. A new photo chosen above replaces it instead." defaultChecked={false} />
          )}
        </section>
      )}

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

      <button type="submit" disabled={working} className={buttonClasses("primary", "w-full sm:w-auto")}>
        {busy ? `${busy}...` : pending ? "Saving..." : person ? "Save changes" : "Add this person"}
      </button>
      <p role="status" className="text-small text-ink-soft">
        {busy ? `${busy}. Please keep this page open.` : ""}
      </p>
    </form>
  );
}
