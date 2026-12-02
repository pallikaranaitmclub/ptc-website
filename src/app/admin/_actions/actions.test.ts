import { beforeEach, describe, expect, it, vi } from "vitest";
import { IDLE } from "@/lib/admin/action-state";
import { ADMIN_MESSAGES } from "@/lib/admin/messages";
import type { AdminContext } from "@/lib/admin/auth";
import type { AdminData } from "@/lib/admin/types";

/**
 * A1 and A2: every admin Server Action checks on the server, for each call,
 * that the caller is signed in and an admin, and refuses otherwise without
 * touching the data. The actions are called directly, as an attacker could.
 */

const ctx = vi.hoisted(() => ({ current: { state: "signed_out" } as AdminContext }));
vi.mock("@/lib/admin/auth", () => ({ getAdminContextForAction: async () => ctx.current }));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`redirect:${url}`);
  },
}));

import * as inbox from "./inbox";
import * as meetings from "./meetings";
import * as people from "./people";
import * as settings from "./settings";
import * as team from "./team";

/** A data object whose every method fails the test if called. */
function trapData(): AdminData {
  return new Proxy({} as AdminData, {
    get: (_t, name) => () => {
      throw new Error(`data.${String(name)} must not be called`);
    },
  });
}

const ACTIONS = Object.entries({ ...inbox, ...meetings, ...people, ...settings, ...team }).filter(
  (e): e is [string, (prev: typeof IDLE, fd: FormData) => Promise<typeof IDLE>] => typeof e[1] === "function",
);

/** A form that would be valid for any action, so only the gate can stop it. */
function fullForm(): FormData {
  const fd = new FormData();
  const id = "00000000-0000-4000-8000-000000000001";
  for (const [k, v] of Object.entries({
    id,
    user_id: id,
    status: "approved",
    handled: "true",
    number: "105",
    date: "2026-12-20",
    start_time: "16:00",
    end_time: "18:00",
    kind: "regular",
    intent: "publish",
    full_name: "Test Person",
  })) {
    fd.set(k, v);
  }
  return fd;
}

describe("admin Server Actions refuse without an admin session", () => {
  it("covers every exported action", () => {
    expect(ACTIONS.map(([name]) => name).sort()).toEqual(
      ["addAdmin", "removeAdmin", "saveMeeting", "savePerson", "saveSettings", "setGuestHandled", "setMessageHandled", "setWishStatus"].sort(),
    );
  });

  for (const [name, action] of ACTIONS) {
    describe(name, () => {
      beforeEach(() => {
        ctx.current = { state: "signed_out" };
      });

      it("A1: refuses when signed out", async () => {
        ctx.current = { state: "signed_out" };
        const result = await action(IDLE, fullForm());
        expect(result).toEqual({ status: "error", message: ADMIN_MESSAGES.signedOut, fieldErrors: {} });
      });

      it("A2: refuses a signed-in non-admin", async () => {
        ctx.current = { state: "not_admin", user: { id: "00000000-0000-4000-8000-000000000009", email: "member@example.com" } };
        const result = await action(IDLE, fullForm());
        expect(result).toEqual({ status: "error", message: ADMIN_MESSAGES.notAdmin, fieldErrors: {} });
      });

      it("refuses when the admin area is not set up or the check fails", async () => {
        ctx.current = { state: "not_configured" };
        expect((await action(IDLE, fullForm())).status).toBe("error");
        ctx.current = { state: "unavailable" };
        expect((await action(IDLE, fullForm())).message).toBe(ADMIN_MESSAGES.unavailable);
      });

      it("never reaches the data for a non-admin, even with a data object present", async () => {
        // A context that claims not_admin must not leak a data object into the action.
        ctx.current = { state: "not_admin", user: { id: "x", email: null }, data: trapData() } as unknown as AdminContext;
        await expect(action(IDLE, fullForm())).resolves.toMatchObject({ status: "error" });
      });
    });
  }
});
