"use client";

import { useState, type ReactNode } from "react";
import { FieldError, describedBy, inputBase, inputBorder } from "@/components/forms/Fields";

const count = (s: string) => [...s].length;

/**
 * A plain-text box with a character counter under it ("120 of 1000
 * characters"). Characters are counted the way the database counts them (an
 * emoji is one). The server checks the limit again; going over is shown here
 * in words, never by colour alone.
 */
export function CountedTextArea({
  id,
  name,
  label,
  max,
  defaultValue,
  error,
  hint,
  optional,
  rows = 4,
}: {
  id: string;
  name: string;
  label: string;
  max: number;
  defaultValue?: string | null;
  error?: string;
  hint?: ReactNode;
  optional?: boolean;
  rows?: number;
}) {
  const [length, setLength] = useState(() => count(defaultValue ?? ""));
  const hintId = hint ? `${id}-hint` : undefined;
  const countId = `${id}-count`;
  const errorId = `${id}-error`;
  const over = length - max;
  return (
    <div>
      <label htmlFor={id} className="block font-semibold text-ink">
        {label}
        {optional && <span className="font-normal text-ink-soft"> (optional)</span>}
      </label>
      {hint && (
        <p id={hintId} className="mt-1 text-small text-ink-soft">
          {hint}
        </p>
      )}
      <textarea
        id={id}
        name={name}
        rows={rows}
        defaultValue={defaultValue ?? undefined}
        onChange={(e) => setLength(count(e.target.value))}
        aria-invalid={error || over > 0 ? true : undefined}
        aria-describedby={describedBy(hintId, countId, error && errorId)}
        className={`mt-2 ${inputBase} ${inputBorder} py-3 leading-normal`}
      />
      <p id={countId} data-testid={`${id}-count`} className={`mt-1 text-small ${over > 0 ? "font-semibold text-true-maroon" : "text-ink-soft"}`}>
        {length} of {max} characters{over > 0 ? `: ${over} too many` : ""}
      </p>
      <FieldError id={errorId}>{error}</FieldError>
    </div>
  );
}
