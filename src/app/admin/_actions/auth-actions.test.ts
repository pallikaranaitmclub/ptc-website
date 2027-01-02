import { beforeEach, describe, expect, it, vi } from "vitest";
import { IDLE } from "@/lib/admin/action-state";
import { ADMIN_MESSAGES } from "@/lib/admin/messages";

/** The sign-in, reset and new-password actions: what they send and the plain words they show. */

const auth = vi.hoisted(() => ({
  signIn: vi.fn<(email: string, password: string, token: string) => Promise<string>>(async () => "ok"),
  requestPasswordReset: vi.fn<(email: string, url: string, token: string) => Promise<string>>(async () => "sent"),
  updatePassword: vi.fn<(password: string) => Promise<string>>(async () => "ok"),
  signOut: vi.fn(async () => {}),
}));
vi.mock("@/lib/admin/auth", () => auth);
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`redirect:${url}`);
  },
}));

import { requestResetAction, setNewPasswordAction, signInAction } from "./auth";

const form = (values: Record<string, string>) => {
  const fd = new FormData();
  for (const [k, v] of Object.entries(values)) fd.set(k, v);
  return fd;
};

beforeEach(() => {
  vi.clearAllMocks();
});

describe("sign-in and reset send the Turnstile token (fix 1)", () => {
  it("sign-in passes the widget's token to signIn", async () => {
    await expect(
      signInAction(IDLE, form({ email: "admin.test@example.com", password: "pw", "cf-turnstile-response": "tok" })),
    ).rejects.toThrow("redirect:/admin");
    expect(auth.signIn).toHaveBeenCalledWith("admin.test@example.com", "pw", "tok");
  });

  it("a missing or refused token shows a plain message", async () => {
    auth.signIn.mockResolvedValueOnce("captcha");
    const r = await signInAction(IDLE, form({ email: "admin.test@example.com", password: "pw" }));
    expect(r).toEqual({ status: "error", message: ADMIN_MESSAGES.captcha, fieldErrors: {} });
    expect(auth.signIn).toHaveBeenCalledWith("admin.test@example.com", "pw", "");
  });

  it("reset passes the token, and a missing one shows the plain message instead of 'sent'", async () => {
    await requestResetAction(IDLE, form({ email: "admin.test@example.com", "cf-turnstile-response": "tok" }));
    expect(auth.requestPasswordReset).toHaveBeenCalledWith("admin.test@example.com", expect.stringMatching(/\/admin\/auth\/confirm$/), "tok");
    auth.requestPasswordReset.mockResolvedValueOnce("captcha");
    const r = await requestResetAction(IDLE, form({ email: "admin.test@example.com" }));
    expect(r).toEqual({ status: "error", message: ADMIN_MESSAGES.captcha, fieldErrors: {} });
  });
});

describe("a new password needs a fresh reset link (fix 3)", () => {
  it("an expired or plain session gets 'This link has expired. Ask for a new one.'", async () => {
    for (const result of ["expired", "signed_out"]) {
      auth.updatePassword.mockResolvedValueOnce(result);
      const r = await setNewPasswordAction(IDLE, form({ password: "a-new-password-1", password_again: "a-new-password-1" }));
      expect(r).toEqual({ status: "error", message: "This link has expired. Ask for a new one.", fieldErrors: {} });
    }
  });
});

describe("after a new password is saved (review fix 1)", () => {
  it("signs the reset session out and opens the sign-in page with a note, so the password works there", async () => {
    await expect(setNewPasswordAction(IDLE, form({ password: "a-new-password-1", password_again: "a-new-password-1" }))).rejects.toThrow(
      "redirect:/admin/login?password_saved=1",
    );
    expect(auth.updatePassword).toHaveBeenCalledWith("a-new-password-1");
    expect(auth.signOut).toHaveBeenCalled();
  });

  it("a login with an authenticator app is told to enter its code first, and is not signed out", async () => {
    auth.updatePassword.mockResolvedValueOnce("needs_code");
    const r = await setNewPasswordAction(IDLE, form({ password: "a-new-password-1", password_again: "a-new-password-1" }));
    expect(r).toEqual({ status: "error", message: "Enter the code from your authenticator app first.", fieldErrors: {} });
    expect(auth.signOut).not.toHaveBeenCalled();
  });

  it("a refused password does not sign out", async () => {
    auth.updatePassword.mockResolvedValueOnce("weak");
    const r = await setNewPasswordAction(IDLE, form({ password: "a-new-password-1", password_again: "a-new-password-1" }));
    expect(r.status).toBe("error");
    expect(auth.signOut).not.toHaveBeenCalled();
  });
});
