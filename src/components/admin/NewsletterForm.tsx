"use client";

import { startTransition, useActionState, useEffect, useRef, useState, type FormEvent } from "react";
import { saveNewsletter } from "@/app/admin/_actions/media";
import { IDLE } from "@/lib/admin/action-state";
import type { AdminNewsletter } from "@/lib/admin/types";
import { FieldError, describedBy, inputBase, inputBorder } from "@/components/forms/Fields";
import { checkPdfBytes, MEDIA_LIMITS } from "@/lib/media/files";
import { resizePhoto } from "@/lib/media/resize";
import { buttonClasses } from "@/components/ui/Button";
import { Input, Notice, Switch, cardClass } from "./ui";
import { uploadFile } from "./upload";

/**
 * Add or edit an issue of The Pallikaranai Pulse. The PDF (up to 10 MB,
 * must start with %PDF) and the optional cover (made smaller in the browser)
 * are uploaded to private-media first; the server moves them to public-media
 * only when the issue is published.
 */
export function NewsletterForm({ issue }: { issue: AdminNewsletter | null }) {
  const [state, run, pending] = useActionState(saveNewsletter, IDLE);
  const [busy, setBusy] = useState<string | null>(null);
  const [local, setLocal] = useState<Record<string, string>>({});
  const errorRef = useRef<HTMLDivElement>(null);
  const errors = { ...state.fieldErrors, ...local };
  const working = pending || busy !== null;

  useEffect(() => {
    if (state.status === "error") errorRef.current?.focus();
  }, [state]);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const fd = new FormData(form);
    const group = Number(fd.get("issue_number"));
    const pdf = fd.get("pdf_file");
    const cover = fd.get("cover_file");
    fd.delete("pdf_file");
    fd.delete("cover_file");
    const problems: Record<string, string> = {};
    if (!issue && !(pdf instanceof File && pdf.size > 0)) problems.pdf = "Add the newsletter PDF.";
    if ((pdf instanceof File && pdf.size > 0) || (cover instanceof File && cover.size > 0)) {
      if (!Number.isInteger(group) || group < 1) problems.issue_number = "Write the issue number, for example 12.";
    }
    if (pdf instanceof File && pdf.size > 0) {
      const p = checkPdfBytes(pdf.size, new Uint8Array(await pdf.slice(0, 8).arrayBuffer()));
      if (p) problems.pdf = p;
    }
    setLocal(problems);
    if (Object.keys(problems).length > 0) {
      errorRef.current?.focus();
      return;
    }
    try {
      if (cover instanceof File && cover.size > 0) {
        setBusy("Making the cover smaller");
        const resized = await resizePhoto(cover, { maxEdge: MEDIA_LIMITS.coverMaxEdge });
        if (!resized.ok) return setLocal({ cover: resized.message });
        setBusy("Uploading the cover");
        const sent = await uploadFile(resized.blob, resized.contentType, "newsletter_cover", group);
        if (!sent.ok) return setLocal({ cover: sent.message });
        fd.set("cover_name", sent.name);
      }
      if (pdf instanceof File && pdf.size > 0) {
        setBusy("Uploading the PDF");
        const sent = await uploadFile(pdf, "application/pdf", "newsletter_pdf", group);
        if (!sent.ok) return setLocal({ pdf: sent.message });
        fd.set("pdf_name", sent.name);
      }
    } finally {
      setBusy(null);
    }
    startTransition(() => run(fd));
  }

  const hasLocal = Object.keys(local).length > 0;
  return (
    <form onSubmit={onSubmit} aria-label={issue ? "Edit issue" : "Add an issue"} className="space-y-6" noValidate>
      <div ref={errorRef} tabIndex={-1}>
        {(state.status === "error" || hasLocal) && <Notice tone="error">{hasLocal ? "Please fix the marked fields and try again." : state.message}</Notice>}
      </div>
      {issue && <input type="hidden" name="id" value={issue.id} />}
      <div className={`${cardClass} space-y-5`}>
        <Input id="nl-number" name="issue_number" type="number" inputMode="numeric" label="Issue number" defaultValue={issue?.issueNumber} error={errors.issue_number} />
        <Input id="nl-title" name="title" label="Title" defaultValue={issue?.title} error={errors.title} hint='For example "Our 100th meeting special".' />
        <div>
          <label htmlFor="nl-month" className="block font-semibold text-ink">
            Month and year
          </label>
          <input
            id="nl-month"
            name="month"
            type="month"
            defaultValue={issue?.publishedOn?.slice(0, 7)}
            aria-invalid={errors.month ? true : undefined}
            aria-describedby={describedBy(errors.month && "nl-month-error")}
            className={`mt-2 ${inputBase} ${inputBorder}`}
          />
          <FieldError id="nl-month-error">{errors.month}</FieldError>
        </div>
        <FileField
          id="nl-pdf"
          name="pdf_file"
          accept="application/pdf"
          label={issue ? "Replace the PDF" : "Newsletter PDF"}
          optional={!!issue}
          hint={issue?.pdfPath ? "A PDF is saved. Choose a file only to replace it. Up to 10 MB." : "A PDF file, up to 10 MB."}
          error={errors.pdf}
        />
        <FileField
          id="nl-cover"
          name="cover_file"
          accept="image/*"
          label={issue?.coverPath ? "Replace the cover picture" : "Cover picture"}
          optional
          hint="A picture of the front page. It is made smaller before upload."
          error={errors.cover}
        />
        {issue?.coverPath && (
          <Switch id="nl-remove-cover" name="remove_cover" label="Remove the cover picture" explanation="The issue is then listed without a picture." defaultChecked={false} />
        )}
        <Switch
          id="nl-published"
          name="published"
          label="Published"
          explanation="When this is on, the issue and its PDF are on the website. Off keeps the files private, for admins only."
          defaultChecked={issue?.published ?? false}
        />
      </div>
      <button type="submit" disabled={working} className={buttonClasses("primary", "w-full sm:w-auto")}>
        {busy ? `${busy}...` : pending ? "Saving..." : issue ? "Save changes" : "Add this issue"}
      </button>
      {busy && (
        <p role="status" className="text-small text-ink-soft">
          {busy}. Please keep this page open.
        </p>
      )}
    </form>
  );
}

export function FileField({
  id,
  name,
  accept,
  label,
  hint,
  error,
  optional,
  onChange,
}: {
  id: string;
  name: string;
  accept: string;
  label: string;
  hint: string;
  error?: string;
  optional?: boolean;
  onChange?: (event: FormEvent<HTMLInputElement>) => void;
}) {
  return (
    <div>
      <label htmlFor={id} className="block font-semibold text-ink">
        {label}
        {optional && <span className="font-normal text-ink-soft"> (optional)</span>}
      </label>
      <p id={`${id}-hint`} className="mt-1 text-small text-ink-soft">
        {hint}
      </p>
      <input
        id={id}
        name={name}
        type="file"
        accept={accept}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy(`${id}-hint`, error && `${id}-error`)}
        onChange={onChange}
        className="mt-2 block w-full rounded-button border border-ink-soft bg-white p-3 text-small file:mr-3 file:min-h-10 file:rounded-button file:border-0 file:bg-loyal-blue file:px-4 file:font-semibold file:text-white"
      />
      <FieldError id={`${id}-error`}>{error}</FieldError>
    </div>
  );
}
