"use client";

import { useActionState } from "react";
import { Notice } from "@/components/admin/ui";
import { buttonClasses } from "@/components/ui/Button";
import { stopEmailsAction, type StopState } from "./actions";

/** The one button that turns the weekly emails off; the page itself changes nothing. */
export function StopForm({ token }: { token: string }) {
  const [state, action, pending] = useActionState<StopState, FormData>(stopEmailsAction, "idle");
  if (state === "done") {
    return (
      <div role="status">
        <Notice tone="ok">Done. You will not get the meeting reminder emails any more. You can turn them back on in My profile.</Notice>
      </div>
    );
  }
  return (
    <form action={action} className="space-y-4">
      {state === "invalid" && <Notice tone="error">This link is not valid. You can turn the emails off in My profile.</Notice>}
      {state === "error" && <Notice tone="error">Something went wrong. Please try again in a few minutes.</Notice>}
      <input type="hidden" name="token" value={token} />
      <button type="submit" disabled={pending} className={buttonClasses("primary", "w-full sm:w-auto")}>
        {pending ? "Stopping..." : "Stop these emails"}
      </button>
    </form>
  );
}
