"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import type { AdminActionState } from "@/lib/admin/action-state";
import { slotHolderText, slotOpen, type AdminSlotGroup } from "@/lib/admin/role-slots";
import type { RoleBooking } from "@/lib/admin/types";
import { buttonClasses } from "@/components/ui/Button";
import { Input, Notice, Select, cardClass, linkClass } from "./ui";
import { useAdminForm } from "./useAdminForm";

type Action = (prev: AdminActionState, fd: FormData) => Promise<AdminActionState>;

/** One small form of the panel: the meeting id, its own message, and the button that says what to do (intent). */
function SlotForm({ action, meetingId, slotId, label, children, className = "" }: { action: Action; meetingId: string; slotId?: string; label: string; children: (state: AdminActionState, pending: boolean) => ReactNode; className?: string }) {
  const { state, pending, onSubmit } = useAdminForm(action);
  return (
    <form onSubmit={onSubmit} aria-label={label} className={`space-y-3 ${className}`} noValidate>
      <input type="hidden" name="meeting_id" value={meetingId} />
      {slotId && <input type="hidden" name="slot_id" value={slotId} />}
      {state.status === "error" && <Notice tone="error">{state.message}</Notice>}
      {state.status === "ok" && <Notice tone="ok">{state.message}</Notice>}
      {children(state, pending)}
    </form>
  );
}

const smallButton = (variant: "primary" | "secondary") => buttonClasses(variant, "w-full sm:w-auto");

/**
 * Role booking on the website, on a meeting's admin screen: switch the
 * meeting to website booking, set up its roles from the template, and
 * assign, clear, rename, add or remove roles. Admins are not bound by the
 * members' rules.
 */
export function RoleSlotsPanel({
  meetingId,
  meetingNumber,
  published,
  roleBooking,
  groups,
  people,
  action,
}: {
  meetingId: string;
  meetingNumber: number;
  published: boolean;
  roleBooking: RoleBooking;
  groups: AdminSlotGroup[];
  people: { id: string; fullName: string }[];
  action: Action;
}) {
  const site = roleBooking === "site";
  const count = groups.reduce((n, g) => n + g.slots.length, 0);
  const booked = groups.reduce((n, g) => n + g.slots.filter((s) => !slotOpen(s)).length, 0);
  const holderOptions = [...people.map((p) => ({ value: `person:${p.id}`, label: p.fullName })), { value: "guest", label: "A guest (type the name below)" }];
  return (
    <section id="site-roles" aria-labelledby="site-roles-title" className="space-y-4 border-t border-cool-gray pt-8" data-testid="site-roles">
      <h2 id="site-roles-title" className="text-h2 font-semibold text-loyal-blue">
        Roles booked on the website
      </h2>
      <p className="text-small text-ink-soft">
        {site
          ? "Members book this meeting's roles on the website. The roles from T360 no longer show for it."
          : "Members book this meeting's roles in T360. Set up the roles here, then switch on Book on website when the club moves from T360."}{" "}
        A booked member&rsquo;s name shows on the website only while &quot;Show this person on the website&quot; is on; a guest shows as &quot;Guest&quot;.
      </p>
      <p data-testid="site-roles-summary">
        {count === 0 ? "No roles set up yet." : `${count} roles, ${booked} booked.`} Booking: <strong>{site ? "on the website" : "in T360"}</strong>
        {site && !published && " (the meeting is a draft, so members cannot book yet)"}.
      </p>
      <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap">
        <SlotForm action={action} meetingId={meetingId} label="Set up roles from the template">
          {(_s, pending) => (
            <button type="submit" name="intent" value="setup" disabled={pending} className={smallButton("secondary")}>
              {pending ? "Setting up..." : "Set up roles from the template"}
            </button>
          )}
        </SlotForm>
        <SlotForm action={action} meetingId={meetingId} label={site ? "Switch back to T360" : "Book on website"}>
          {(_s, pending) =>
            site ? (
              <button type="submit" name="intent" value="booking_off" disabled={pending} className={smallButton("secondary")}>
                Switch back to T360
              </button>
            ) : (
              <button type="submit" name="intent" value="booking_on" disabled={pending || count === 0} className={smallButton("primary")}>
                Book on website
              </button>
            )
          }
        </SlotForm>
      </div>
      {site && booked > 0 && <p className="text-small text-ink-soft">To switch back to T360, clear every booking first. Nothing is moved to T360.</p>}

      {groups.map((g) => (
        <div key={g.group} className="space-y-2">
          <h3 id={`slots-${g.group}`} className="text-h3 font-semibold text-loyal-blue">
            {g.label}
          </h3>
          <ul className={`${cardClass} divide-y divide-cool-gray py-0 sm:py-0`} aria-labelledby={`slots-${g.group}`}>
            {g.slots.map((s) => (
              <li key={s.id} className="py-3" data-testid="site-slot-row">
                <div className="flex flex-col gap-1 sm:flex-row sm:justify-between sm:gap-4">
                  <span className="font-semibold">{s.roleName}</span>
                  <span>{slotHolderText(s)}</span>
                </div>
                <details className="mt-2">
                  <summary className="inline-flex min-h-11 cursor-pointer items-center font-semibold text-loyal-blue">
                    Change<span className="sr-only"> {s.roleName}</span>
                  </summary>
                  <div className="mt-3 space-y-6">
                    <SlotForm action={action} meetingId={meetingId} slotId={s.id} label={`Assign ${s.roleName}`}>
                      {(state, pending) => (
                        <>
                          <Select id={`holder-${s.id}`} name="holder" label="Who has this role" options={holderOptions} placeholder="Choose a person" error={state.fieldErrors.holder} />
                          <Input id={`guest-${s.id}`} name="guest_name" label="Guest's name" optional hint="Only for a guest. The website shows Guest." error={state.fieldErrors.guest_name} />
                          <button type="submit" name="intent" value="assign" disabled={pending} className={smallButton("primary")}>
                            Assign
                          </button>
                        </>
                      )}
                    </SlotForm>
                    <SlotForm action={action} meetingId={meetingId} slotId={s.id} label={`Rename ${s.roleName}`}>
                      {(state, pending) => (
                        <>
                          <Input id={`name-${s.id}`} name="name" label="Role name" defaultValue={s.roleName} error={state.fieldErrors.name} />
                          <button type="submit" name="intent" value="rename" disabled={pending} className={smallButton("secondary")}>
                            Rename
                          </button>
                        </>
                      )}
                    </SlotForm>
                    <SlotForm action={action} meetingId={meetingId} slotId={s.id} label={slotOpen(s) ? `Remove ${s.roleName}` : `Clear ${s.roleName}`}>
                      {(_state, pending) =>
                        slotOpen(s) ? (
                          <button type="submit" name="intent" value="remove" disabled={pending} className={smallButton("secondary")}>
                            Remove this role
                          </button>
                        ) : (
                          <button type="submit" name="intent" value="clear" disabled={pending} className={smallButton("secondary")}>
                            Clear this booking
                          </button>
                        )
                      }
                    </SlotForm>
                  </div>
                </details>
              </li>
            ))}
          </ul>
        </div>
      ))}

      <SlotForm action={action} meetingId={meetingId} label="Add a role" className={cardClass}>
        {(state, pending) => (
          <>
            <Input id="new-slot-name" name="name" label="Add a role" hint="For example Evaluator 6." error={state.fieldErrors.name} />
            <button type="submit" name="intent" value="add" disabled={pending} className={smallButton("secondary")}>
              Add role
            </button>
          </>
        )}
      </SlotForm>
      {site && published && (
        <p>
          <Link href={`/meetings/${meetingNumber}`} className={linkClass}>
            See the roles on the website
          </Link>
        </p>
      )}
    </section>
  );
}
