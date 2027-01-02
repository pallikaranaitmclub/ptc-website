import { beforeEach, describe, expect, it, vi } from "vitest";
import { IDLE } from "@/lib/admin/action-state";
import type { AdminContext } from "@/lib/admin/auth";
import { ADMIN_MESSAGES } from "@/lib/admin/messages";
import { AdminError, type AdminData } from "@/lib/admin/types";

/** Two-step sign-in actions: what they ask of the sign-in module and the plain words they show. */

const ctx = vi.hoisted(() => ({ current: { state: "signed_out" } as AdminContext }));
vi.mock("@/lib/admin/auth", () => ({ getAdminContextForAction: async () => ctx.current }));
const step = vi.hoisted(() => ({
  verifySecondStepCode: vi.fn<(code: string, options: { markSession: boolean }) => Promise<string>>(async () => "ok"),
  startSecondStepSetup: vi.fn<() => Promise<unknown>>(async () => ({ ok: true, key: "TESTKEYTESTKEY23", uri: "otpauth://totp/Test:someone@example.com?secret=TESTKEYTESTKEY23", replaced: false })),
  finishSecondStepSetup: vi.fn<(code: string) => Promise<string>>(async () => "on"),
}));
vi.mock("@/lib/admin/second-step", () => step);
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`redirect:${url}`);
  },
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

import { confirmTwoStep, finishTwoStepAction, requireTwoStep, startTwoStepAction, verifyResetCodeAction, verifySignInCodeAction } from "./two-step";

const form = (values: Record<string, string>) => {
  const fd = new FormData();
  for (const [k, v] of Object.entries(values)) fd.set(k, v);
  return fd;
};
const error = (message: string, fieldErrors: Record<string, string> = {}) => ({ status: "error", message, fieldErrors });
/** A message shown under the code field, with no notice above the form. */
const underTheField = (message: string) => error("", { code: message });
const USER = { id: "00000000-0000-4000-8000-000000000001", email: "admin@example.com" };
const OTHER = "00000000-0000-4000-8000-000000000002";

function asAdmin(data: Partial<AdminData>) {
  ctx.current = { state: "admin", user: USER, data: data as AdminData };
}

beforeEach(() => {
  vi.clearAllMocks();
  ctx.current = { state: "signed_out" };
});

describe("the code step after the password", () => {
  it("a right code opens the admin pages; spaces in the code are ignored", async () => {
    await expect(verifySignInCodeAction(IDLE, form({ code: "123 456" }))).rejects.toThrow("redirect:/admin");
    expect(step.verifySecondStepCode).toHaveBeenCalledExactlyOnceWith("123456", { markSession: true });
  });

  it("a wrong code says so under the code field and opens nothing", async () => {
    step.verifySecondStepCode.mockResolvedValueOnce("wrong");
    expect(await verifySignInCodeAction(IDLE, form({ code: "000000" }))).toEqual(underTheField("That code is not right. Check the app and try again."));
  });

  it("anything that is not 6 digits is not sent on", async () => {
    for (const code of ["", "12345", "1234567", "abcdef"]) {
      expect(await verifySignInCodeAction(IDLE, form({ code }))).toEqual(underTheField(ADMIN_MESSAGES.enterCode));
    }
    expect(step.verifySecondStepCode).not.toHaveBeenCalled();
  });

  it.each([
    ["try_again", ADMIN_MESSAGES.unavailable],
    ["unavailable", ADMIN_MESSAGES.unavailable],
    ["too_many", ADMIN_MESSAGES.tooManyTries],
    ["signed_out", ADMIN_MESSAGES.signedOut],
  ])("%s shows its plain message", async (result, message) => {
    step.verifySecondStepCode.mockResolvedValueOnce(result);
    expect(await verifySignInCodeAction(IDLE, form({ code: "123456" }))).toEqual(error(message));
  });

  it("the too-many message says how long to wait; before a new password it adds that a new link may be needed", async () => {
    expect(ADMIN_MESSAGES.tooManyTries).toBe("Too many tries. Wait 15 minutes, then try again.");
    step.verifySecondStepCode.mockResolvedValueOnce("too_many");
    expect(await verifySignInCodeAction(IDLE, form({ code: "123456" }))).toEqual(error("Too many tries. Wait 15 minutes, then try again."));
    step.verifySecondStepCode.mockResolvedValueOnce("too_many");
    expect(await verifyResetCodeAction(IDLE, form({ code: "123456" }))).toEqual(error("Too many tries. Wait 15 minutes, then try again. You may need to ask for a new link."));
    step.finishSecondStepSetup.mockResolvedValueOnce("too_many");
    expect(await finishTwoStepAction(IDLE, form({ code: "123456" }))).toEqual(error("Too many tries. Wait 15 minutes, then try again."));
  });

  it("before a new password, a right code goes back to the new password page", async () => {
    await expect(verifyResetCodeAction(IDLE, form({ code: "123456" }))).rejects.toThrow("redirect:/admin/reset");
    // this code step never records the session as checked for the admin pages
    expect(step.verifySecondStepCode).toHaveBeenCalledExactlyOnceWith("123456", { markSession: false });
    step.verifySecondStepCode.mockResolvedValueOnce("wrong");
    expect(await verifyResetCodeAction(IDLE, form({ code: "123456" }))).toEqual(underTheField(ADMIN_MESSAGES.wrongCode));
  });
});

describe("setting up", () => {
  it("start answers with the QR picture, drawn on the server, and the key", async () => {
    const r = await startTwoStepAction();
    expect(r.status).toBe("ready");
    expect(r.key).toBe("TESTKEYTESTKEY23");
    expect(r.qr.startsWith("<svg")).toBe(true);
    expect(r.qr).toContain("<title>QR code for your authenticator app</title>");
    // the picture is the code only: the key is not written into it as text
    expect(r.qr).not.toContain("TESTKEYTESTKEY23");
  });

  it.each([
    ["not_allowed", ADMIN_MESSAGES.adminsOnly],
    ["not_available", ADMIN_MESSAGES.twoStepNotAvailable],
    ["signed_out", ADMIN_MESSAGES.signedOut],
    ["unavailable", ADMIN_MESSAGES.unavailable],
  ])("start refused (%s) shows its plain message and no picture or key", async (reason, message) => {
    step.startSecondStepSetup.mockResolvedValueOnce({ ok: false, reason });
    expect(await startTwoStepAction()).toEqual({ status: "error", message, qr: "", key: "", replaced: false });
  });

  it("a right first code goes to the page that shows where the login stands", async () => {
    await expect(finishTwoStepAction(IDLE, form({ code: "123456" }))).rejects.toThrow("redirect:/admin/two-step");
    step.finishSecondStepSetup.mockResolvedValueOnce("awaiting");
    await expect(finishTwoStepAction(IDLE, form({ code: "123456" }))).rejects.toThrow("redirect:/admin/two-step");
  });

  it.each([
    ["try_again", ADMIN_MESSAGES.unavailable],
    ["too_many", ADMIN_MESSAGES.tooManyTries],
    ["start_again", ADMIN_MESSAGES.startAgain],
    ["not_allowed", ADMIN_MESSAGES.adminsOnly],
    ["unavailable", ADMIN_MESSAGES.unavailable],
  ])("finish answering %s shows its plain message", async (result, message) => {
    step.finishSecondStepSetup.mockResolvedValueOnce(result);
    expect(await finishTwoStepAction(IDLE, form({ code: "123456" }))).toEqual(error(message));
  });

  it("a wrong first code shows under the code field", async () => {
    step.finishSecondStepSetup.mockResolvedValueOnce("wrong");
    expect(await finishTwoStepAction(IDLE, form({ code: "123456" }))).toEqual(underTheField(ADMIN_MESSAGES.wrongCode));
  });

  it("starting again after an unfinished start says the key is a new one", async () => {
    step.startSecondStepSetup.mockResolvedValueOnce({ ok: true, key: "TESTKEYTESTKEY23", uri: "otpauth://totp/Test:someone@example.com?secret=TESTKEYTESTKEY23", replaced: true });
    expect((await startTwoStepAction()).replaced).toBe(true);
    expect((await startTwoStepAction()).replaced).toBe(false);
  });

  it("a first code that is not 6 digits is not sent on", async () => {
    expect(await finishTwoStepAction(IDLE, form({ code: "12 34" }))).toEqual(underTheField(ADMIN_MESSAGES.enterCode));
    expect(step.finishSecondStepSetup).not.toHaveBeenCalled();
  });
});

describe("Team: confirming another admin's two-step sign-in", () => {
  it("an admin confirms by user id", async () => {
    const confirmSecondStep = vi.fn(async () => {});
    asAdmin({ confirmSecondStep });
    expect(await confirmTwoStep(IDLE, form({ user_id: OTHER.toUpperCase() }))).toEqual({ status: "ok", message: "Confirmed. They can use the admin pages now.", fieldErrors: {} });
    expect(confirmSecondStep).toHaveBeenCalledExactlyOnceWith(OTHER);
  });

  it("a bad id never reaches the database", async () => {
    const confirmSecondStep = vi.fn(async () => {});
    asAdmin({ confirmSecondStep });
    expect((await confirmTwoStep(IDLE, form({ user_id: "not-an-id" }))).status).toBe("error");
    expect(confirmSecondStep).not.toHaveBeenCalled();
  });

  it.each([
    [new AdminError("second_step", "second_step_not_set_up"), "They have not set up two-step sign-in yet. Ask them to set it up first."],
    [new AdminError("second_step", "second_step_older_than_admin"), "The authenticator app was set up before this login became an admin. Ask them to set it up again."],
    [new AdminError("not_found", "admin"), "That admin was not found. Please reload the page."],
    [new AdminError("not_allowed"), ADMIN_MESSAGES.notAdmin],
    [new AdminError("unavailable"), ADMIN_MESSAGES.unavailable],
  ])("a refusal (%s) is explained in plain words", async (refusal, message) => {
    asAdmin({
      confirmSecondStep: async () => {
        throw refusal;
      },
    });
    expect(await confirmTwoStep(IDLE, form({ user_id: OTHER }))).toEqual(error(message));
  });

  it("is refused for anyone who is not an admin in this session", async () => {
    ctx.current = { state: "needs_second_step", user: USER };
    expect(await confirmTwoStep(IDLE, form({ user_id: OTHER }))).toEqual(error(ADMIN_MESSAGES.needsSecondStep));
  });
});

describe("Settings: require two-step sign-in for all admins", () => {
  it("an admin turns it on", async () => {
    const requireSecondStep = vi.fn(async () => {});
    asAdmin({ requireSecondStep });
    expect(await requireTwoStep()).toEqual({ status: "ok", message: "Two-step sign-in is now required for all admins.", fieldErrors: {} });
    expect(requireSecondStep).toHaveBeenCalledOnce();
  });

  it("fewer than two admins with two-step sign-in: says what is needed", async () => {
    asAdmin({
      requireSecondStep: async () => {
        throw new AdminError("second_step", "needs_two_confirmed_admins");
      },
    });
    expect(await requireTwoStep()).toEqual(error("Needs 2 admins with two-step sign-in."));
  });

  it("is refused when signed out", async () => {
    expect(await requireTwoStep()).toEqual(error(ADMIN_MESSAGES.signedOut));
  });
});

describe("removing an admin", () => {
  it("the last admin with two-step sign-in cannot be removed while it is required", async () => {
    const { removeAdmin } = await import("./team");
    asAdmin({
      removeAdmin: async () => {
        throw new AdminError("last_admin", "confirmed");
      },
    });
    expect(await removeAdmin(IDLE, form({ user_id: OTHER }))).toEqual(error("At least one admin with two-step sign-in must remain. Confirm another admin first."));
  });
});
