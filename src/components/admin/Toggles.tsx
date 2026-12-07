"use client";

import { useActionState } from "react";
import { IDLE, type AdminActionState } from "@/lib/admin/action-state";
import { buttonClasses } from "@/components/ui/Button";
import { Notice } from "./ui";

type Action = (prev: AdminActionState, fd: FormData) => Promise<AdminActionState>;

/** One tap to mark a guest or message as dealt with (or new again). The page refreshes after. */
export function HandledToggle({ id, handled, action, doneLabel, name }: { id: string; handled: boolean; action: Action; doneLabel: string; name: string }) {
  const [state, run, pending] = useActionState(action, IDLE);
  return (
    <form action={run} className="space-y-2">
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="handled" value={handled ? "false" : "true"} />
      <button type="submit" disabled={pending} className={buttonClasses(handled ? "secondary" : "primary", "min-h-11 px-4 py-2 text-small")}>
        {pending ? "Saving..." : handled ? "Mark as new again" : doneLabel}
        <span className="sr-only"> ({name})</span>
      </button>
      {state.status === "error" && <Notice tone="error">{state.message}</Notice>}
    </form>
  );
}
