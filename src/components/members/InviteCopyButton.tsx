"use client";

import { useState } from "react";
import { buttonClasses } from "@/components/ui/Button";

/** "Copy for WhatsApp": puts the invite text on the clipboard to paste into a chat. The text also shows on the page. */
export function InviteCopyButton({ text }: { text: string }) {
  const [status, setStatus] = useState<"idle" | "copied" | "failed">("idle");
  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setStatus("copied");
    } catch {
      setStatus("failed");
    }
  }
  return (
    <div className="space-y-2">
      <button type="button" onClick={copy} className={buttonClasses("primary", "w-full sm:w-auto")}>
        Copy for WhatsApp
      </button>
      <p role="status" className="text-small">
        {status === "copied" && "Copied. Paste it into a WhatsApp chat."}
        {status === "failed" && "Copying did not work here. Press and hold the text above to copy it."}
      </p>
    </div>
  );
}
