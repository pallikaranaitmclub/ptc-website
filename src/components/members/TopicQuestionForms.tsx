"use client";

import { useEffect, useRef } from "react";
import { Notice, TextArea, cardClass } from "@/components/admin/ui";
import { useAdminForm } from "@/components/admin/useAdminForm";
import { buttonClasses } from "@/components/ui/Button";
import type { AdminActionState } from "@/lib/admin/action-state";
import { SAVED_QUESTION_MAX } from "@/lib/table-topics/saved";

type Action = (prev: AdminActionState, fd: FormData) => Promise<AdminActionState>;

/** Adds one question to the club's list; the box empties after a save. */
export function AddQuestionForm({ action }: { action: Action }) {
  const { state, pending, onSubmit } = useAdminForm(action);
  const formRef = useRef<HTMLFormElement>(null);
  const noticeRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (state.status === "ok") formRef.current?.reset();
    if (state.status !== "idle") noticeRef.current?.focus();
  }, [state]);

  return (
    <form ref={formRef} onSubmit={onSubmit} aria-label="Add a question" className={`${cardClass} space-y-4`} noValidate>
      <h2 className="text-h3 font-semibold text-loyal-blue">Add a question</h2>
      <div ref={noticeRef} tabIndex={-1}>
        {state.status === "error" && <Notice tone="error">{state.message}</Notice>}
        {state.status === "ok" && <Notice tone="ok">{state.message}</Notice>}
      </div>
      <TextArea id="q-question" name="question" label="Your question" rows={2} hint={`One question, up to ${SAVED_QUESTION_MAX} characters.`} error={state.fieldErrors.question} />
      <button type="submit" disabled={pending} className={buttonClasses("primary", "w-full sm:w-auto")}>
        {pending ? "Saving..." : "Save question"}
      </button>
    </form>
  );
}

/** Removes one question; the page then lists the rest. */
export function RemoveQuestionForm({ id, question, action }: { id: string; question: string; action: Action }) {
  const { state, pending, onSubmit } = useAdminForm(action);
  return (
    <form onSubmit={onSubmit} className="shrink-0">
      <input type="hidden" name="id" value={id} />
      <button type="submit" disabled={pending} className={buttonClasses("secondary", "min-h-11 px-4 py-2 text-small")}>
        {pending ? "Removing..." : "Remove"}
        <span className="sr-only">: {question}</span>
      </button>
      {state.status === "error" && <Notice tone="error">{state.message}</Notice>}
    </form>
  );
}
