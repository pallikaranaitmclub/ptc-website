"use client";

import { startTransition, useActionState, type FormEvent } from "react";
import { IDLE, type AdminActionState } from "@/lib/admin/action-state";

type Action = (prev: AdminActionState, fd: FormData) => Promise<AdminActionState>;

/**
 * useActionState for the longer admin forms. Submitting through onSubmit
 * keeps what the admin typed when the server sends back an error (a plain
 * form action resets the fields). The pressed button's name and value
 * (for example intent=draft) are sent too.
 */
export function useAdminForm(action: Action) {
  const [state, run, pending] = useActionState(action, IDLE);
  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const submitter = (event.nativeEvent as SubmitEvent).submitter as HTMLElement | null;
    const fd = new FormData(event.currentTarget, submitter);
    startTransition(() => run(fd));
  }
  return { state, pending, onSubmit };
}
