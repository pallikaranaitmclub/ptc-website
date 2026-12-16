"use client";

import { Input, Notice } from "@/components/admin/ui";
import { useAdminForm } from "@/components/admin/useAdminForm";
import { buttonClasses } from "@/components/ui/Button";
import type { AdminActionState } from "@/lib/admin/action-state";
import type { RoleDetails, SlotKind } from "@/lib/roles/site-booking";

type Action = (prev: AdminActionState, fd: FormData) => Promise<AdminActionState>;

/** Book or Withdraw for one slot: one button, the answer in plain words under it. */
export function SlotButton({ action, slotId, label, roleName, variant }: { action: Action; slotId: string; label: string; roleName: string; variant: "primary" | "secondary" }) {
  const { state, pending, onSubmit } = useAdminForm(action);
  return (
    <form onSubmit={onSubmit} className="w-full sm:w-auto" aria-label={`${label} ${roleName}`}>
      <input type="hidden" name="slot_id" value={slotId} />
      <button type="submit" disabled={pending} className={buttonClasses(variant, "w-full sm:w-auto")}>
        {pending ? "Please wait..." : label}
        <span className="sr-only"> {roleName}</span>
      </button>
      {state.status === "error" && (
        <div className="mt-2">
          <Notice tone="error">{state.message}</Notice>
        </div>
      )}
    </form>
  );
}

const FIELDS: Record<"speech" | "grammarian" | "tmod", { name: string; label: string; key: keyof RoleDetails; numeric?: boolean; hint?: string }[]> = {
  speech: [
    { name: "speech_title", label: "Speech title", key: "speechTitle" },
    { name: "pathways_path", label: "Pathways path", key: "pathwaysPath", hint: "For example Presentation Mastery." },
    { name: "pathways_level", label: "Level (1 to 5)", key: "pathwaysLevel", numeric: true },
    { name: "project", label: "Project", key: "project" },
    { name: "minutes_min", label: "Minutes, fewest", key: "minutesMin", numeric: true },
    { name: "minutes_max", label: "Minutes, most", key: "minutesMax", numeric: true },
  ],
  grammarian: [
    { name: "word", label: "Word of the day", key: "word" },
    { name: "idiom", label: "Idiom", key: "idiom" },
    { name: "quote", label: "Quote", key: "quote" },
  ],
  tmod: [{ name: "theme", label: "Theme", key: "theme" }],
};

/** The details of the member's own role: only the fields its kind of role has. */
export function RoleDetailsForm({ action, slotId, roleName, kind, details }: { action: Action; slotId: string; roleName: string; kind: "speech" | "grammarian" | "tmod"; details: RoleDetails }) {
  const { state, pending, onSubmit } = useAdminForm(action);
  const id = (name: string) => `${name}-${slotId}`;
  return (
    <form onSubmit={onSubmit} aria-label={`Details for ${roleName}`} className="mt-3 space-y-4" noValidate>
      <input type="hidden" name="slot_id" value={slotId} />
      {state.status === "error" && <Notice tone="error">{state.message}</Notice>}
      {state.status === "ok" && <Notice tone="ok">{state.message}</Notice>}
      {FIELDS[kind].map((f) => (
        <Input
          key={f.name}
          id={id(f.name)}
          name={f.name}
          label={f.label}
          optional
          hint={f.hint}
          inputMode={f.numeric ? "numeric" : undefined}
          defaultValue={details[f.key]}
          error={state.fieldErrors[f.name]}
        />
      ))}
      <button type="submit" disabled={pending} className={buttonClasses("primary", "w-full sm:w-auto")}>
        {pending ? "Saving..." : "Save details"}
      </button>
    </form>
  );
}

export type DetailKind = Exclude<SlotKind, null | "table_topics">;
