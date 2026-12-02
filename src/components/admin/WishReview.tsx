"use client";

import { useActionState } from "react";
import { IDLE, type AdminActionState } from "@/lib/admin/action-state";
import type { GuestbookStatus, Wish } from "@/lib/admin/types";
import { buttonClasses } from "@/components/ui/Button";
import { EmptyState, Notice, cardClass } from "./ui";

type Action = (prev: AdminActionState, fd: FormData) => Promise<AdminActionState>;

const BUTTONS: Record<GuestbookStatus, { status: GuestbookStatus; label: string; variant: "primary" | "secondary" }[]> = {
  pending: [
    { status: "approved", label: "Approve", variant: "primary" },
    { status: "rejected", label: "Reject", variant: "secondary" },
  ],
  approved: [{ status: "rejected", label: "Hide from the website", variant: "secondary" }],
  rejected: [{ status: "approved", label: "Approve after all", variant: "secondary" }],
};

/**
 * One tap approves or rejects a wish. The result line stays at the top with
 * an Undo button (moves the wish back to waiting), so a wrong tap is easy to fix.
 */
export function WishReview({ wishes, tab, action, dates }: { wishes: Wish[]; tab: GuestbookStatus; action: Action; dates: Record<string, string> }) {
  const [state, run, pending] = useActionState(action, IDLE);
  return (
    <div className="space-y-4">
      <div aria-live="polite">
        {state.status === "error" && <Notice tone="error">{state.message}</Notice>}
        {state.status === "ok" && (
          <div className="flex flex-col gap-3 rounded-button border-2 border-loyal-blue bg-white p-4 sm:flex-row sm:items-center sm:justify-between">
            <p role="status" className="font-semibold text-loyal-blue">
              {state.message}
            </p>
            {state.undo && (
              <form action={run}>
                <input type="hidden" name="id" value={state.undo.id} />
                <input type="hidden" name="status" value={state.undo.status} />
                <button type="submit" disabled={pending} className={buttonClasses("secondary", "min-h-11 px-4 py-2")}>
                  Undo
                </button>
              </form>
            )}
          </div>
        )}
      </div>
      {wishes.length === 0 ? (
        <EmptyState>
          {tab === "pending" ? "No wishes are waiting. New wishes from the guestbook show here." : tab === "approved" ? "No wishes are approved yet." : "No rejected wishes."}
        </EmptyState>
      ) : (
        <ul className="space-y-3" aria-label="Wishes">
          {wishes.map((w) => (
            <li key={w.id} className={`${cardClass} space-y-3`} data-testid="wish-row">
              <p className="font-heading font-semibold text-ink">
                {w.displayName}
                {w.relation && <span className="font-body font-normal text-ink-soft">, {w.relation}</span>}
              </p>
              <p className="whitespace-pre-line">{w.message}</p>
              <p className="text-small text-ink-soft">Sent {dates[w.id]}</p>
              <div className="flex flex-wrap gap-2">
                {BUTTONS[tab].map((b) => (
                  <form key={b.status} action={run}>
                    <input type="hidden" name="id" value={w.id} />
                    <input type="hidden" name="status" value={b.status} />
                    <button type="submit" disabled={pending} className={buttonClasses(b.variant, "min-w-32")}>
                      {b.label}
                      <span className="sr-only"> the wish from {w.displayName}</span>
                    </button>
                  </form>
                ))}
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
