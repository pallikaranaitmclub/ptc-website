import { readdirSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { IDLE, type AdminActionState } from "@/lib/admin/action-state";
import type { AdminContext } from "@/lib/admin/auth";
import { ADMIN_MESSAGES } from "@/lib/admin/messages";
import type { AdminData } from "@/lib/admin/types";

/**
 * Two-step sign-in: every admin Server Action in this folder refuses an admin
 * whose session has not passed the authenticator app code, one who still has
 * to set up, and one who waits for another admin, with the plain message for
 * each, and without touching the data. The actions are called directly.
 */

const ctx = vi.hoisted(() => ({ current: { state: "signed_out" } as AdminContext }));
vi.mock("@/lib/admin/auth", () => ({ getAdminContextForAction: async () => ctx.current, signOut: async () => {} }));
// The sign-in and setup steps of two-step.ts are not behind the admin gate; their own tests cover them.
vi.mock("@/lib/admin/second-step", () => ({}));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`redirect:${url}`);
  },
}));

type Action = (prev: AdminActionState, fd: FormData) => Promise<AdminActionState>;

/** Actions that run before a person is an admin: signing in and out, the reset, the code step and setting up. */
const BEFORE_THE_GATE = new Set([
  "auth.ts:signInAction",
  "auth.ts:signOutAction",
  "auth.ts:requestResetAction",
  "auth.ts:setNewPasswordAction",
  "two-step.ts:verifySignInCodeAction",
  "two-step.ts:verifyResetCodeAction",
  "two-step.ts:startTwoStepAction",
  "two-step.ts:finishTwoStepAction",
]);

const FILES = readdirSync(join(process.cwd(), "src/app/admin/_actions"))
  .filter((f) => f.endsWith(".ts") && !f.endsWith(".test.ts"))
  .sort();

/** A data object whose every method fails the test if called. */
function trapData(): AdminData {
  return new Proxy({} as AdminData, {
    get: (_t, name) => () => {
      throw new Error(`data.${String(name)} must not be called`);
    },
  });
}

function anyForm(): FormData {
  const fd = new FormData();
  const id = "00000000-0000-4000-8000-000000000001";
  for (const [k, v] of Object.entries({ id, user_id: id, person_id: id, meeting_id: id, slot_id: id, email: "someone.test@example.com", intent: "save", op: "add", code: "123456" })) fd.set(k, v);
  return fd;
}

const USER = { id: "00000000-0000-4000-8000-000000000009", email: "admin@example.com" };
const STATES: [AdminContext["state"], string][] = [
  ["needs_second_step", ADMIN_MESSAGES.needsSecondStep],
  ["needs_setup", ADMIN_MESSAGES.needsSetup],
  ["awaiting_confirmation", ADMIN_MESSAGES.awaitingConfirmation],
];

const modules = await Promise.all(FILES.map(async (f) => [f, (await import(`./${f.replace(/\.ts$/, "")}`)) as Record<string, unknown>] as const));
const ACTIONS = modules.flatMap(([file, mod]) =>
  Object.entries(mod)
    .filter((e): e is [string, Action] => typeof e[1] === "function" && !BEFORE_THE_GATE.has(`${file}:${e[0]}`))
    .map(([name, action]) => ({ file, name, action })),
);

describe("admin Server Actions and two-step sign-in", () => {
  beforeEach(() => {
    ctx.current = { state: "signed_out" };
  });

  it("finds the actions of every file in the folder", () => {
    expect(FILES).toContain("team.ts");
    expect(FILES).toContain("two-step.ts");
    expect(ACTIONS.length).toBeGreaterThanOrEqual(46);
    expect(ACTIONS.map((a) => a.name)).toEqual(expect.arrayContaining(["confirmTwoStep", "requireTwoStep", "addAdmin", "removeAdmin", "saveSettings", "agendaAction", "roleSlotAction"]));
  });

  for (const { file, name, action } of ACTIONS) {
    for (const [state, message] of STATES) {
      it(`${file} ${name} refuses ${state}`, async () => {
        // Even if a data object were present, the action must not reach it.
        ctx.current = { state, user: USER, data: trapData() } as unknown as AdminContext;
        const result = await action(IDLE, anyForm());
        expect(result).toMatchObject({ status: "error", message });
      });
    }
  }
});
