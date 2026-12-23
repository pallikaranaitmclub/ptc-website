"use client";

import { useEffect, useRef } from "react";
import { FieldError, describedBy, inputBase, inputBorder } from "@/components/forms/Fields";
import { Notice, cardClass } from "@/components/admin/ui";
import { useAdminForm } from "@/components/admin/useAdminForm";
import { buttonClasses } from "@/components/ui/Button";
import type { AdminActionState } from "@/lib/admin/action-state";
import { KIND_LABELS, MONTHS, type MonthDay, type SpecialDayKind, type SpecialDays } from "@/lib/special-days/dates";

type Action = (prev: AdminActionState, fd: FormData) => Promise<AdminActionState>;

function DayMonth({ kind, value, error }: { kind: SpecialDayKind; value: MonthDay | null; error?: string }) {
  const errorId = `sd-${kind}-error`;
  const select = `mt-1 ${inputBase} ${inputBorder} appearance-auto`;
  const invalid = { "aria-invalid": error ? true : undefined, "aria-describedby": describedBy(error && errorId) };
  return (
    <fieldset>
      <legend className="font-semibold text-ink">
        {KIND_LABELS[kind]} <span className="font-normal text-ink-soft">(optional)</span>
      </legend>
      <div className="mt-1 grid max-w-sm grid-cols-[1fr_2fr] gap-3">
        <label className="text-small text-ink-soft">
          Day
          <select name={`${kind}_day`} defaultValue={value?.day ?? ""} className={select} {...invalid}>
            <option value="">-</option>
            {Array.from({ length: 31 }, (_, i) => (
              <option key={i + 1} value={i + 1}>
                {i + 1}
              </option>
            ))}
          </select>
        </label>
        <label className="text-small text-ink-soft">
          Month
          <select name={`${kind}_month`} defaultValue={value?.month ?? ""} className={select} {...invalid}>
            <option value="">-</option>
            {MONTHS.map((m, i) => (
              <option key={m} value={i + 1}>
                {m}
              </option>
            ))}
          </select>
        </label>
      </div>
      <FieldError id={errorId}>{error}</FieldError>
    </fieldset>
  );
}

/** Birthday and wedding anniversary, day and month only: on My profile (the member's own) and on a person's admin page (personId set). */
export function SpecialDaysForm({ days, action, personId }: { days: SpecialDays; action: Action; personId?: string }) {
  const { state, pending, onSubmit } = useAdminForm(action);
  const noticeRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (state.status !== "idle") noticeRef.current?.focus();
  }, [state]);
  return (
    <form onSubmit={onSubmit} aria-label="Birthday and anniversary" className={`${cardClass} space-y-4`} noValidate data-testid="special-days">
      <h2 className="text-h3 font-semibold text-loyal-blue">Birthday and anniversary</h2>
      <p className="text-small text-ink-soft">
        {personId
          ? "Day and month only. Seen only by admins and this member, never on the website."
          : "So the club can wish you on your day. Day and month only, no year. Seen only by you and the club admins, never on the website."}
      </p>
      <div ref={noticeRef} tabIndex={-1}>
        {state.status === "error" && <Notice tone="error">{state.message}</Notice>}
        {state.status === "ok" && <Notice tone="ok">{state.message}</Notice>}
      </div>
      {personId && <input type="hidden" name="person_id" value={personId} />}
      <DayMonth kind="birthday" value={days.birthday} error={state.fieldErrors.birthday} />
      <DayMonth kind="anniversary" value={days.anniversary} error={state.fieldErrors.anniversary} />
      <button type="submit" disabled={pending} className={buttonClasses("secondary", "w-full sm:w-auto")}>
        {pending ? "Saving..." : "Save dates"}
      </button>
    </form>
  );
}
