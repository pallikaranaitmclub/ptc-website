"use client";

import { useEffect, useState } from "react";
import { Input, Notice, cardClass } from "@/components/admin/ui";
import { useAdminForm } from "@/components/admin/useAdminForm";
import { CopyButton } from "@/components/room/CopyButton";
import { buttonClasses } from "@/components/ui/Button";
import type { AdminActionState } from "@/lib/admin/action-state";
import { whatsappSendUrl } from "@/lib/links";

type Action = (prev: AdminActionState, fd: FormData) => Promise<AdminActionState>;

function download(url: string, name: string) {
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
}

/**
 * The flyer with Share on WhatsApp, Download and the caption. On a phone,
 * Share opens the phone's own share sheet with the picture and the caption
 * (https://developer.mozilla.org/docs/Web/API/Navigator/share). Where a
 * browser cannot share files (most computers), it downloads the picture and
 * opens WhatsApp with the caption. The picture is loaded first, because a
 * share must start straight from the tap.
 */
export function FlyerPanel({ imageUrl, fileName, alt, caption }: { imageUrl: string; fileName: string; alt: string; caption: string }) {
  const [picture, setPicture] = useState<{ file: File; url: string } | null>(null);
  const [note, setNote] = useState<{ tone: "ok" | "error"; text: string } | null>(null);

  useEffect(() => {
    let url: string | null = null;
    const stop = new AbortController();
    (async () => {
      const res = await fetch(imageUrl, { signal: stop.signal });
      if (!res.ok) throw new Error(String(res.status));
      const blob = await res.blob();
      if (stop.signal.aborted) return;
      url = URL.createObjectURL(blob);
      setPicture({ file: new File([blob], fileName, { type: "image/png" }), url });
    })().catch(() => {
      if (!stop.signal.aborted) setNote({ tone: "error", text: "The flyer could not be made right now. Please reload the page." });
    });
    return () => {
      stop.abort();
      if (url) URL.revokeObjectURL(url);
    };
  }, [imageUrl, fileName]);

  async function share() {
    if (!picture) return;
    const data = { files: [picture.file], text: caption };
    if (typeof navigator.canShare === "function" && navigator.canShare(data)) {
      // Some phones drop the caption when a picture is shared, so it is on the clipboard too.
      void navigator.clipboard?.writeText(caption).catch(() => {});
      try {
        await navigator.share(data);
        setNote({ tone: "ok", text: "If the caption is missing in WhatsApp, press and hold there and paste it. It is already copied." });
      } catch (e) {
        if (!(e instanceof DOMException && e.name === "AbortError")) setNote({ tone: "error", text: "Sharing did not work here. Download the flyer and copy the caption instead." });
      }
      return;
    }
    window.open(whatsappSendUrl(caption), "_blank", "noopener");
    download(picture.url, fileName);
    setNote({ tone: "ok", text: "The flyer is downloaded. Pick the group in WhatsApp and attach the picture." });
  }

  return (
    <div className="grid gap-6 md:grid-cols-2">
      <div className="aspect-[4/5] w-full overflow-hidden rounded-card border border-cool-gray bg-fair-gray">
        {picture ? (
          // eslint-disable-next-line @next/next/no-img-element -- a picture made in the browser from a blob
          <img src={picture.url} alt={alt} width={1080} height={1350} className="h-full w-full" data-testid="flyer-picture" />
        ) : (
          <p className="p-6 text-ink-soft">{note?.tone === "error" ? "No picture." : "Making the flyer..."}</p>
        )}
      </div>
      <div className="space-y-4">
        <div className="flex flex-col gap-3">
          <button type="button" onClick={share} disabled={!picture} className={buttonClasses("primary", "w-full")}>
            Share on WhatsApp
          </button>
          <button type="button" onClick={() => picture && download(picture.url, fileName)} disabled={!picture} className={buttonClasses("secondary", "w-full")}>
            Download flyer
          </button>
        </div>
        {note && <Notice tone={note.tone}>{note.text}</Notice>}
        <h2 className="font-semibold">Caption</h2>
        <p className="rounded-card bg-fair-gray p-3 text-small break-words whitespace-pre-line" data-testid="flyer-caption">
          {caption}
        </p>
        <CopyButton text={caption} label="Copy caption" />
      </div>
    </div>
  );
}

/** Where the Thursday email goes, and sending this meeting's flyer there now. */
export function FlyerEmailForms({ email, meetingId, saveAction, sendAction }: { email: string; meetingId: string; saveAction: Action; sendAction: Action }) {
  const save = useAdminForm(saveAction);
  const send = useAdminForm(sendAction);
  const notice = (s: AdminActionState) => (
    <div role="status">
      {s.status === "error" && <Notice tone="error">{s.message}</Notice>}
      {s.status === "ok" && <Notice tone="ok">{s.message}</Notice>}
    </div>
  );
  return (
    <section aria-labelledby="flyer-email-title" className={`${cardClass} space-y-4`} data-testid="flyer-email">
      <h2 id="flyer-email-title" className="text-h3 font-semibold text-loyal-blue">
        Thursday email
      </h2>
      <p>{email ? `On, to ${email}.` : "Off. Add an email address to turn it on."}</p>
      <form onSubmit={save.onSubmit} aria-label="Flyer email" className="space-y-4" noValidate>
        {notice(save.state)}
        <Input
          id="flyer_email"
          name="flyer_email"
          type="email"
          inputMode="email"
          label="Send the flyer to"
          defaultValue={email}
          error={save.state.fieldErrors.flyer_email}
          hint="Every Thursday around 10 AM India time: the next meeting's flyer and caption. Leave it blank to turn it off."
          autoComplete="off"
        />
        <button type="submit" disabled={save.pending} className={buttonClasses("primary", "w-full sm:w-auto")}>
          {save.pending ? "Saving..." : "Save email address"}
        </button>
      </form>
      {email && (
        <form onSubmit={send.onSubmit} aria-label="Send this flyer now" className="space-y-2" noValidate>
          {notice(send.state)}
          <input type="hidden" name="meeting_id" value={meetingId} />
          <button type="submit" disabled={send.pending} className={buttonClasses("secondary", "w-full sm:w-auto")}>
            {send.pending ? "Sending..." : "Email me this flyer now"}
          </button>
        </form>
      )}
    </section>
  );
}
