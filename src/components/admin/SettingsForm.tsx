"use client";

import { useEffect, useRef } from "react";
import type { AdminActionState } from "@/lib/admin/action-state";
import { publicField, settingField } from "@/lib/admin/validate";
import { buttonClasses } from "@/components/ui/Button";
import { Input, Notice, Switch, cardClass } from "./ui";
import { useAdminForm } from "./useAdminForm";

type Action = (prev: AdminActionState, fd: FormData) => Promise<AdminActionState>;

export type SettingView = {
  key: string;
  label: string;
  hint?: string;
  kind: "text" | "phone" | "url";
  group: string;
  optional?: boolean;
  hasPublicSwitch?: boolean;
  value: string;
  isPublic: boolean;
};

export function SettingsForm({ settings, action }: { settings: SettingView[]; action: Action }) {
  const { state, pending, onSubmit } = useAdminForm(action);
  const topRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (state.status !== "idle") topRef.current?.focus();
  }, [state]);
  const groups = [...new Set(settings.map((s) => s.group))];
  return (
    <form onSubmit={onSubmit} aria-label="Site settings" className="space-y-8" noValidate>
      <div ref={topRef} tabIndex={-1}>
        {state.status === "error" && <Notice tone="error">{state.message}</Notice>}
        {state.status === "ok" && <Notice tone="ok">{state.message}</Notice>}
      </div>
      {groups.map((group, gi) => (
        <section key={group} aria-labelledby={`g-${gi}`} className={`${cardClass} space-y-5`}>
          <h2 id={`g-${gi}`} className="text-h3 font-semibold text-loyal-blue">
            {group}
          </h2>
          {settings
            .filter((s) => s.group === group)
            .map((s) => (
              <div key={s.key} className="space-y-3">
                <Input
                  id={`set-${s.key}`}
                  name={settingField(s.key)}
                  label={s.label}
                  hint={s.hint}
                  optional={s.optional}
                  type={s.kind === "phone" ? "tel" : s.kind === "url" ? "url" : "text"}
                  inputMode={s.kind === "phone" ? "tel" : s.kind === "url" ? "url" : "text"}
                  defaultValue={s.value}
                  error={state.fieldErrors[settingField(s.key)]}
                />
                {s.hasPublicSwitch && (
                  <Switch
                    id={`pub-${s.key}`}
                    name={publicField(s.key)}
                    label="Show this number on the website"
                    explanation="When this is off, the website keeps showing the club's standard number instead of this one."
                    defaultChecked={s.isPublic}
                  />
                )}
              </div>
            ))}
        </section>
      ))}
      <button type="submit" disabled={pending} className={buttonClasses("primary", "w-full sm:w-auto")}>
        {pending ? "Saving..." : "Save settings"}
      </button>
    </form>
  );
}
