"use client";

import { useActionState } from "react";
import { Notice } from "@/components/admin/ui";
import { buttonClasses } from "@/components/ui/Button";
import { stopGuestEmailsAction, type GuestStopState } from "./actions";

/** The one button that turns the guest emails off; the page itself changes nothing. */
export function GuestStopForm({ token }: { token: string }) {
  const [state, action, pending] = useActionState<GuestStopState, FormData>(stopGuestEmailsAction, "idle");
  if (state === "done") {
    return (
      <div role="status">
        <Notice tone="ok">Done. The club will not email you again about your visits.</Notice>
      </div>
    );
  }
  return (
    <form action={action} className="space-y-4">
      {state === "invalid" && <Notice tone="error">This link is not valid. Please message the club on WhatsApp and we will stop the emails.</Notice>}
      {state === "error" && <Notice tone="error">Something went wrong. Please try again in a few minutes.</Notice>}
      <input type="hidden" name="token" value={token} />
      <button type="submit" disabled={pending} className={buttonClasses("primary", "w-full sm:w-auto")}>
        {pending ? "Stopping..." : "Stop these emails"}
      </button>
    </form>
  );
}
