"use client";

import { useState } from "react";
import { buttonClasses } from "@/components/ui/Button";

/** Puts a text on the clipboard; says so in a status line. The text also shows on the page, so it can be copied by hand. */
export function CopyButton({ text, label, variant = "secondary" }: { text: string; label: string; variant?: "primary" | "secondary" }) {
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
    <div className="space-y-1">
      <button type="button" onClick={copy} className={buttonClasses(variant, "w-full sm:w-auto")}>
        {label}
      </button>
      <p role="status" className="text-small">
        {status === "copied" && "Copied."}
        {status === "failed" && "Copying did not work here. Press and hold the text to copy it."}
      </p>
    </div>
  );
}
