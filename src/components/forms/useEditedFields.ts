"use client";

import { useState, type FormEvent } from "react";
import type { FieldErrors } from "@/lib/forms/fields";

/**
 * Hides a field's error message as soon as the visitor edits that field (any
 * change event from a control with that name). `also` lists other errors an
 * edit answers, such as the contact form's phone-or-email rule. Call reset()
 * on every submit, so the next round of errors shows in full.
 */
export function useEditedFields<F extends string>(also: Partial<Record<string, readonly F[]>> = {}) {
  const [edited, setEdited] = useState<ReadonlySet<string>>(() => new Set());

  function onEdit(event: FormEvent<HTMLFormElement>) {
    const name = (event.target as { name?: unknown }).name;
    if (typeof name !== "string" || name === "") return;
    const names = [name, ...(also[name] ?? [])];
    setEdited((prev) => (names.every((n) => prev.has(n)) ? prev : new Set([...prev, ...names])));
  }

  function visible(errors: FieldErrors<F>): FieldErrors<F> {
    if (edited.size === 0) return errors;
    return Object.fromEntries(Object.entries(errors).filter(([field]) => !edited.has(field))) as FieldErrors<F>;
  }

  function reset() {
    setEdited(new Set());
  }

  return { onEdit, visible, reset };
}
