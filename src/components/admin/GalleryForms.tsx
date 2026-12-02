"use client";

import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState, type ChangeEvent } from "react";
import { addPhotos, savePhoto } from "@/app/admin/_actions/media";
import { IDLE } from "@/lib/admin/action-state";
import { CONSENT_TEXT } from "@/lib/admin/media-forms";
import type { AdminPhoto } from "@/lib/admin/types";
import { formatBytes } from "@/lib/media/files";
import { resizePhoto } from "@/lib/media/resize";
import { buttonClasses } from "@/components/ui/Button";
import { Input, Notice, Switch, cardClass } from "./ui";
import { uploadFile } from "./upload";
import { useAdminForm } from "./useAdminForm";

type FileStatus = { key: string; label: string; state: "working" | "done" | "error"; note: string };

/**
 * Upload photos from the phone for one meeting. Each photo is made smaller in
 * the browser (at most 2000px, WebP or JPEG at about 80%, no EXIF or GPS
 * data), sent to private-media, then saved as a private photo without consent.
 */
export function PhotoUploader({ meeting }: { meeting: { id: string; number: number } }) {
  const router = useRouter();
  const inputId = useId();
  const [busy, setBusy] = useState(false);
  const [files, setFiles] = useState<FileStatus[]>([]);
  const [notice, setNotice] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  async function onChoose(event: ChangeEvent<HTMLInputElement>) {
    const chosen = [...(event.target.files ?? [])];
    if (chosen.length === 0) return;
    setBusy(true);
    setNotice(null);
    const list: FileStatus[] = chosen.map((f, i) => ({ key: `${i}-${f.name}`, label: f.name || `Photo ${i + 1}`, state: "working", note: "Waiting" }));
    setFiles(list);
    const update = (i: number, patch: Partial<FileStatus>) => {
      list[i] = { ...list[i], ...patch };
      setFiles([...list]);
    };
    const names: string[] = [];
    for (const [i, file] of chosen.entries()) {
      update(i, { note: "Making it smaller" });
      const resized = await resizePhoto(file);
      if (!resized.ok) {
        update(i, { state: "error", note: resized.message });
        continue;
      }
      update(i, { note: `Uploading (${resized.width} x ${resized.height}, ${formatBytes(resized.blob.size)})` });
      const sent = await uploadFile(resized.blob, resized.contentType, "photo", meeting.number);
      if (!sent.ok) {
        update(i, { state: "error", note: sent.message });
        continue;
      }
      names.push(sent.name);
      update(i, { state: "done", note: `Uploaded: ${resized.width} x ${resized.height} pixels, ${formatBytes(resized.blob.size)}` });
    }
    if (names.length > 0) {
      const fd = new FormData();
      fd.set("meeting_id", meeting.id);
      for (const n of names) fd.append("name", n);
      const result = await addPhotos(IDLE, fd);
      setNotice({ tone: result.status === "ok" ? "ok" : "error", text: result.message });
      router.refresh();
    } else {
      setNotice({ tone: "error", text: "No photo was uploaded. See the reasons below." });
    }
    if (inputRef.current) inputRef.current.value = "";
    setBusy(false);
  }

  return (
    <section aria-labelledby={`${inputId}-title`} className={`${cardClass} space-y-4`}>
      <h2 id={`${inputId}-title`} className="text-h3 font-semibold text-loyal-blue">
        Add photos from Meeting #{meeting.number}
      </h2>
      <p className="text-small text-ink-soft">
        Choose one or more photos. They are made smaller on your phone first (to save data), and stay private until you tick consent and
        publish each one. Photos over 15 MB cannot be used.
      </p>
      <div>
        <label htmlFor={inputId} className={buttonClasses("primary", `w-full cursor-pointer sm:w-auto ${busy ? "pointer-events-none opacity-60" : ""}`)}>
          {busy ? "Uploading..." : "Choose photos"}
        </label>
        <input
          ref={inputRef}
          id={inputId}
          type="file"
          accept="image/*"
          multiple
          disabled={busy}
          onChange={onChoose}
          className="sr-only"
          data-testid="photo-input"
        />
      </div>
      {notice && <Notice tone={notice.tone}>{notice.text}</Notice>}
      {files.length > 0 && (
        <ul className="space-y-2" aria-label="Upload progress" aria-live="polite">
          {files.map((f) => (
            <li key={f.key} className="rounded-button border border-cool-gray p-3 text-small" data-testid="upload-row">
              <span className="block font-semibold break-all">{f.label}</span>
              <span className={f.state === "error" ? "font-semibold text-true-maroon" : "text-ink-soft"}>
                {f.state === "error" && <span className="sr-only">Error: </span>}
                {f.note}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** One photo: preview, words, consent, Publish. */
export function PhotoCard({ photo, previewUrl }: { photo: AdminPhoto; previewUrl: string | null }) {
  const { state, pending, onSubmit } = useAdminForm(savePhoto);
  const errorRef = useRef<HTMLDivElement>(null);
  const e = state.fieldErrors;
  const isPublic = photo.storagePath.startsWith("public-media/");
  const id = photo.id.slice(0, 8);
  useEffect(() => {
    if (state.status === "error") errorRef.current?.focus();
  }, [state]);
  return (
    <form onSubmit={onSubmit} aria-label="Photo details" className={`${cardClass} space-y-4`} noValidate data-testid="photo-card">
      <input type="hidden" name="id" value={photo.id} />
      <div className="relative aspect-[4/3] overflow-hidden rounded-button bg-fair-gray">
        {previewUrl ? (
          // A short-lived signed link to a possibly private file: never through the image optimizer.
          // eslint-disable-next-line @next/next/no-img-element
          <img src={previewUrl} alt={photo.altText ?? "Uploaded photo, no description yet"} className="absolute inset-0 size-full object-cover" loading="lazy" />
        ) : (
          <p className="p-4 text-small text-ink-soft">The file for this photo is missing. Delete this photo and upload it again.</p>
        )}
      </div>
      <p className={`text-small font-semibold ${isPublic && photo.published ? "text-loyal-blue" : "text-true-maroon"}`} data-testid="photo-status">
        {isPublic && photo.published ? "On the website" : "Private: only admins can see it"}
      </p>
      <div ref={errorRef} tabIndex={-1}>
        {state.status === "error" && <Notice tone="error">{state.message}</Notice>}
        {state.status === "ok" && <Notice tone="ok">{state.message}</Notice>}
      </div>
      <Input id={`cap-${id}`} name="caption" label="Caption" optional defaultValue={photo.caption} error={e.caption} hint="Shown under the photo." />
      <Input
        id={`alt-${id}`}
        name="alt_text"
        label="Describe the photo"
        defaultValue={photo.altText}
        error={e.alt_text}
        hint='For people who cannot see it, for example "A member speaking at the lectern". Needed before publishing.'
      />
      <Switch
        id={`consent-${id}`}
        name="consent"
        label={CONSENT_TEXT}
        explanation="Tick this only after asking them. Without it the photo stays private."
        defaultChecked={photo.consentConfirmed}
      />
      <Switch
        id={`pub-${id}`}
        name="published"
        label="Publish"
        explanation="Show this photo in the gallery. Works only with the consent box ticked."
        defaultChecked={photo.published}
      />
      <button type="submit" disabled={pending} className={buttonClasses("primary", "w-full sm:w-auto")}>
        {pending ? "Saving..." : "Save photo"}
      </button>
    </form>
  );
}
