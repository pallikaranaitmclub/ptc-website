"use client";

import { buttonClasses } from "@/components/ui/Button";

/** Opens the browser's print dialog. Never printed itself. */
export function PrintButton({ label = "Print the agenda" }: { label?: string }) {
  return (
    <button type="button" onClick={() => window.print()} className={buttonClasses("secondary", "print:hidden")}>
      {label}
    </button>
  );
}
