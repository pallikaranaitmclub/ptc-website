import { beforeEach, describe, expect, it, vi } from "vitest";
import { MEMBER_MESSAGES } from "@/lib/members/messages";
import { MEMBER_LOGIN_IDLE } from "@/lib/members/login-state";
import { MemberError } from "@/lib/members/types";
import { IDLE } from "@/lib/admin/action-state";

/** The member Server Actions: what they send and the plain words they show (A1 to A5). */

const auth = vi.hoisted(() => ({
  requestMemberCode: vi.fn<(email: string, token: string) => Promise<string>>(async () => "sent"),
  verifyMemberCode: vi.fn<(email: string, code: string) => Promise<string>>(async () => "ok"),
  signInMember: vi.fn<(email: string, password: string, token: string) => Promise<string>>(async () => "ok"),
  setMemberPassword: vi.fn<(password: string) => Promise<string>>(async () => "ok"),
  getMemberContextForAction: vi.fn<() => Promise<unknown>>(),
}));
vi.mock("@/lib/members/auth", () => auth);
const adminAuth = vi.hoisted(() => ({ signOut: vi.fn(async () => {}) }));
vi.mock("@/lib/admin/auth", () => adminAuth);
const step = vi.hoisted(() => ({ verifySecondStepCode: vi.fn<(code: string, options: { markSession: boolean }) => Promise<string>>(async () => "ok") }));
vi.mock("@/lib/admin/second-step", () => step);
const refresh = vi.hoisted(() => ({ refreshPublic: vi.fn() }));
vi.mock("@/lib/admin/revalidate", () => refresh);
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`redirect:${url}`);
  },
}));

import { requestCodeAction, saveProfileAction, saveReminderEmailsAction, setPasswordAction, signInMemberAction, signOutMemberAction, verifyAppCodeAction, verifyCodeAction } from "./actions";

const form = (values: Record<string, string>) => {
  const fd = new FormData();
  for (const [k, v] of Object.entries(values)) fd.set(k, v);
  return fd;
};

const PROFILE = {
  id: "5e000000-0000-4000-8000-00000000000a",
  fullName: "Nila Membertest",
  bio: null,
  phone: null,
  email: null,
  consentProfile: false,
  consentPhoto: false,
  consentPhone: false,
  consentEmail: false,
  hasPhoto: false,
};

function signedInMember() {
  const data = { myProfile: vi.fn(async () => PROFILE), updateMyProfile: vi.fn(async () => {}) };
  auth.getMemberContextForAction.mockResolvedValue({ state: "member", user: { id: "u", email: null }, profile: PROFILE, data });
  return data;
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("step 1: email (A1, A2)", () => {
  it("passes the email and the widget's token, then shows the code step", async () => {
    const r = await requestCodeAction(MEMBER_LOGIN_IDLE, form({ email: " nila.membertest@example.com ", "cf-turnstile-response": "tok" }));
    expect(auth.requestMemberCode).toHaveBeenCalledWith("nila.membertest@example.com", "tok");
    expect(r).toMatchObject({ step: "code", status: "ok", email: "nila.membertest@example.com", message: MEMBER_MESSAGES.codeSent });
  });

  it("a missing email is a field error and Auth is not called", async () => {
    const r = await requestCodeAction(MEMBER_LOGIN_IDLE, form({ email: "not-an-email", "cf-turnstile-response": "tok" }));
    expect(r).toMatchObject({ step: "email", status: "error", fieldErrors: { email: MEMBER_MESSAGES.enterEmail } });
    expect(auth.requestMemberCode).not.toHaveBeenCalled();
  });

  it.each([
    ["captcha", MEMBER_MESSAGES.captcha],
    ["unknown_email", "This email isn't set up for member login. Ask ExCom."],
    ["too_many", MEMBER_MESSAGES.tooMany],
    ["unavailable", MEMBER_MESSAGES.unavailable],
  ])("%s -> a plain message, still on the email step", async (result, message) => {
    auth.requestMemberCode.mockResolvedValueOnce(result);
    const r = await requestCodeAction(MEMBER_LOGIN_IDLE, form({ email: "nobody@example.com", "cf-turnstile-response": "tok" }));
    expect(r).toMatchObject({ step: "email", status: "error", message, email: "nobody@example.com" });
  });
});

describe("step 2: the code (A3)", () => {
  it("a right code signs in and goes to choosing a password", async () => {
    await expect(verifyCodeAction(MEMBER_LOGIN_IDLE, form({ email: "nila.membertest@example.com", code: " 123 456 " }))).rejects.toThrow("redirect:/members/password");
    expect(auth.verifyMemberCode).toHaveBeenCalledWith("nila.membertest@example.com", "123456");
  });

  it("anything but 6 digits is a field error and Auth is not called", async () => {
    const r = await verifyCodeAction(MEMBER_LOGIN_IDLE, form({ email: "nila.membertest@example.com", code: "12a45" }));
    expect(r).toMatchObject({ step: "code", status: "error", fieldErrors: { code: MEMBER_MESSAGES.enterCode } });
    expect(auth.verifyMemberCode).not.toHaveBeenCalled();
  });

  it("a wrong or expired code says so and stays on the code step (a new code can be asked for there)", async () => {
    auth.verifyMemberCode.mockResolvedValueOnce("invalid");
    const r = await verifyCodeAction(MEMBER_LOGIN_IDLE, form({ email: "nila.membertest@example.com", code: "000000" }));
    expect(r).toMatchObject({ step: "code", status: "error", message: MEMBER_MESSAGES.wrongCode, email: "nila.membertest@example.com" });
  });

  it("too many tries and failures are plain messages", async () => {
    auth.verifyMemberCode.mockResolvedValueOnce("too_many");
    expect(await verifyCodeAction(MEMBER_LOGIN_IDLE, form({ email: "a@example.com", code: "123456" }))).toMatchObject({ message: MEMBER_MESSAGES.tooMany });
    auth.verifyMemberCode.mockResolvedValueOnce("unavailable");
    expect(await verifyCodeAction(MEMBER_LOGIN_IDLE, form({ email: "a@example.com", code: "123456" }))).toMatchObject({ message: MEMBER_MESSAGES.unavailable });
  });

  it("without the email from step 1 it goes back to the email step", async () => {
    const r = await verifyCodeAction(MEMBER_LOGIN_IDLE, form({ code: "123456" }));
    expect(r).toMatchObject({ step: "email", status: "error" });
    expect(auth.verifyMemberCode).not.toHaveBeenCalled();
  });
});

describe("My profile save (A5)", () => {
  const save = (values: Record<string, string>) => saveProfileAction(IDLE, form(values));

  it("sends only the bio and the four switches, then refreshes the public pages like an admin save", async () => {
    const data = signedInMember();
    const r = await save({ bio: "  Hello from Nila  ", consent_profile: "on", consent_email: "on", full_name: "Hacked", phone: "1", kind: "alumni" });
    expect(data.updateMyProfile).toHaveBeenCalledWith({ bio: "Hello from Nila", consentProfile: true, consentPhoto: false, consentPhone: false, consentEmail: true });
    expect(refresh.refreshPublic).toHaveBeenCalledWith("content-people", "content-testimonials");
    expect(r).toEqual({ status: "ok", message: MEMBER_MESSAGES.saved, fieldErrors: {} });
  });

  it("an empty bio is saved as none", async () => {
    const data = signedInMember();
    await save({ bio: "   " });
    expect(data.updateMyProfile).toHaveBeenCalledWith(expect.objectContaining({ bio: null }));
  });

  it("a bio over 2000 characters is a field error and nothing is saved", async () => {
    const data = signedInMember();
    const r = await save({ bio: "x".repeat(2001) });
    expect(r).toMatchObject({ status: "error", fieldErrors: { bio: MEMBER_MESSAGES.bioTooLong } });
    expect(data.updateMyProfile).not.toHaveBeenCalled();
  });

  it.each([
    ["signed_out", MEMBER_MESSAGES.signedOut],
    ["not_linked", "Your login isn't linked to a member profile yet. Ask ExCom."],
    ["unavailable", MEMBER_MESSAGES.unavailable],
    ["not_configured", MEMBER_MESSAGES.unavailable],
  ])("%s -> a plain message and nothing saved", async (state, message) => {
    auth.getMemberContextForAction.mockResolvedValueOnce({ state });
    const r = await save({ bio: "x", consent_profile: "on" });
    expect(r).toEqual({ status: "error", message, fieldErrors: {} });
    expect(refresh.refreshPublic).not.toHaveBeenCalled();
  });

  it.each([
    ["not_linked", MEMBER_MESSAGES.notLinked],
    ["invalid", MEMBER_MESSAGES.invalid],
    ["signed_out", MEMBER_MESSAGES.signedOut],
    ["unavailable", MEMBER_MESSAGES.unavailable],
  ] as const)("a refused save (%s) shows a plain message and refreshes nothing", async (code, message) => {
    const data = signedInMember();
    data.updateMyProfile.mockRejectedValueOnce(new MemberError(code));
    const r = await save({ bio: "x" });
    expect(r).toEqual({ status: "error", message, fieldErrors: {} });
    expect(refresh.refreshPublic).not.toHaveBeenCalled();
  });
});

describe("My profile save when the photo is on the website (review fix 3)", () => {
  const save = (values: Record<string, string>) => saveProfileAction(IDLE, form(values));
  const ON_SITE = { ...PROFILE, consentProfile: true, consentPhoto: true, hasPhoto: true };

  function memberWithPublicPhoto() {
    const data = { myProfile: vi.fn(async () => ON_SITE), updateMyProfile: vi.fn(async () => {}) };
    auth.getMemberContextForAction.mockResolvedValue({ state: "member", user: { id: "u", email: null }, profile: ON_SITE, data });
    return data;
  }

  it("switching photo off is refused, so the save is tried once more with photo and profile as saved: bio, phone and email still save", async () => {
    const data = memberWithPublicPhoto();
    data.updateMyProfile.mockRejectedValueOnce(new MemberError("public_photo"));
    const r = await save({ bio: "New bio", consent_profile: "on", consent_phone: "on" });
    expect(data.updateMyProfile).toHaveBeenCalledTimes(2);
    expect(data.updateMyProfile).toHaveBeenNthCalledWith(1, { bio: "New bio", consentProfile: true, consentPhoto: false, consentPhone: true, consentEmail: false });
    expect(data.updateMyProfile).toHaveBeenNthCalledWith(2, { bio: "New bio", consentProfile: true, consentPhoto: true, consentPhone: true, consentEmail: false });
    expect(r).toEqual({ status: "ok", message: MEMBER_MESSAGES.savedExceptPhoto, fieldErrors: {} });
    expect(MEMBER_MESSAGES.savedExceptPhoto).toMatch(/Ask ExCom/);
    expect(refresh.refreshPublic).toHaveBeenCalledWith("content-people", "content-testimonials");
  });

  it("switching phone off together with profile off: phone still saves, profile stays as saved", async () => {
    const data = memberWithPublicPhoto();
    data.updateMyProfile.mockRejectedValueOnce(new MemberError("public_photo"));
    const r = await save({ bio: "", consent_photo: "on" });
    expect(data.updateMyProfile).toHaveBeenNthCalledWith(2, { bio: null, consentProfile: true, consentPhoto: true, consentPhone: false, consentEmail: false });
    expect(r.status).toBe("ok");
  });

  it("if the second try is refused too, nothing saved and the plain photo message shows", async () => {
    const data = memberWithPublicPhoto();
    data.updateMyProfile.mockRejectedValue(new MemberError("public_photo"));
    const r = await save({ bio: "x" });
    expect(data.updateMyProfile).toHaveBeenCalledTimes(2);
    expect(r).toEqual({ status: "error", message: MEMBER_MESSAGES.publicPhoto, fieldErrors: {} });
    expect(refresh.refreshPublic).not.toHaveBeenCalled();
  });

  it("no second try when photo and profile were not being changed", async () => {
    const data = memberWithPublicPhoto();
    data.updateMyProfile.mockRejectedValueOnce(new MemberError("public_photo"));
    const r = await save({ bio: "x", consent_profile: "on", consent_photo: "on" });
    expect(data.updateMyProfile).toHaveBeenCalledTimes(1);
    expect(r).toEqual({ status: "error", message: MEMBER_MESSAGES.publicPhoto, fieldErrors: {} });
  });

  it("another error on the first try is not retried", async () => {
    const data = memberWithPublicPhoto();
    data.updateMyProfile.mockRejectedValueOnce(new MemberError("invalid"));
    const r = await save({ bio: "x" });
    expect(data.updateMyProfile).toHaveBeenCalledTimes(1);
    expect(r).toEqual({ status: "error", message: MEMBER_MESSAGES.invalid, fieldErrors: {} });
  });
});

describe("sign out", () => {
  it("ends the session and goes to the member login page", async () => {
    await expect(signOutMemberAction()).rejects.toThrow("redirect:/members/login?signed_out=1");
    expect(adminAuth.signOut).toHaveBeenCalled();
  });
});

describe("Meeting reminder emails switch (weekly announcement cycle, scenario 5)", () => {
  function member() {
    const data = { setMyWeeklyEmails: vi.fn(async () => {}) };
    auth.getMemberContextForAction.mockResolvedValue({ state: "member", user: { id: "u", email: null }, profile: PROFILE, data });
    return data;
  }

  it("turns the member's own emails off when the switch is not ticked, and on when it is", async () => {
    const data = member();
    expect(await saveReminderEmailsAction(IDLE, form({}))).toMatchObject({ status: "ok", message: MEMBER_MESSAGES.remindersOff });
    expect(data.setMyWeeklyEmails).toHaveBeenLastCalledWith(false);
    expect(await saveReminderEmailsAction(IDLE, form({ weekly_emails: "on" }))).toMatchObject({ status: "ok", message: MEMBER_MESSAGES.remindersOn });
    expect(data.setMyWeeklyEmails).toHaveBeenLastCalledWith(true);
  });

  it("signed out or not linked: nothing is saved", async () => {
    auth.getMemberContextForAction.mockResolvedValue({ state: "signed_out" });
    expect(await saveReminderEmailsAction(IDLE, form({}))).toMatchObject({ status: "error", message: MEMBER_MESSAGES.signedOut });
    auth.getMemberContextForAction.mockResolvedValue({ state: "not_linked" });
    expect(await saveReminderEmailsAction(IDLE, form({}))).toMatchObject({ status: "error", message: MEMBER_MESSAGES.notLinked });
  });

  it("a failure shows the plain message", async () => {
    const data = member();
    data.setMyWeeklyEmails.mockRejectedValue(new MemberError("unavailable"));
    expect(await saveReminderEmailsAction(IDLE, form({}))).toMatchObject({ status: "error", message: MEMBER_MESSAGES.unavailable });
  });
});

describe("email and password", () => {
  it("signs in and goes to My profile", async () => {
    await expect(signInMemberAction(IDLE, form({ email: " nila.membertest@example.com ", password: " spaces kept ", "cf-turnstile-response": "tok" }))).rejects.toThrow(/^redirect:\/members$/);
    expect(auth.signInMember).toHaveBeenCalledWith("nila.membertest@example.com", " spaces kept ", "tok");
  });

  it("missing fields are marked and Auth is not called", async () => {
    expect((await signInMemberAction(IDLE, form({}))).fieldErrors).toEqual({ email: MEMBER_MESSAGES.enterEmail, password: MEMBER_MESSAGES.enterPassword });
    expect(auth.signInMember).not.toHaveBeenCalled();
  });

  it.each([
    ["invalid", MEMBER_MESSAGES.wrongPassword],
    ["captcha", MEMBER_MESSAGES.captcha],
    ["too_many", MEMBER_MESSAGES.tooMany],
    ["unavailable", MEMBER_MESSAGES.unavailable],
  ])("%s -> a plain message", async (result, message) => {
    auth.signInMember.mockResolvedValueOnce(result);
    expect(await signInMemberAction(IDLE, form({ email: "a@example.com", password: "x", "cf-turnstile-response": "tok" }))).toMatchObject({ status: "error", message });
  });
});

describe("choosing a password", () => {
  const good = { password: "ten-letters-or-more", password_again: "ten-letters-or-more" };

  it("saves it and goes to My profile with a notice", async () => {
    await expect(setPasswordAction(IDLE, form(good))).rejects.toThrow("redirect:/members?password_saved=1");
    expect(auth.setMemberPassword).toHaveBeenCalledWith(good.password);
  });

  it("under 10 characters, or two different ones, is a field error", async () => {
    expect((await setPasswordAction(IDLE, form({ password: "nine-char", password_again: "nine-char" }))).fieldErrors.password).toBe("Use at least 10 characters.");
    expect((await setPasswordAction(IDLE, form({ ...good, password_again: "something-else" }))).fieldErrors.password_again).toBeTruthy();
    expect(auth.setMemberPassword).not.toHaveBeenCalled();
  });

  it("a grant that ran out asks for a new code", async () => {
    auth.setMemberPassword.mockResolvedValueOnce("expired");
    await expect(setPasswordAction(IDLE, form(good))).rejects.toThrow("redirect:/members/password?expired=1");
  });

  it.each(["same", "weak"])("%s is a field error", async (result) => {
    auth.setMemberPassword.mockResolvedValueOnce(result);
    expect((await setPasswordAction(IDLE, form(good))).fieldErrors.password).toBeTruthy();
  });
});

describe("a login with an authenticator app sets a new password after its code", () => {
  const good = { password: "a-new-password-1", password_again: "a-new-password-1" };

  it("the password is not saved before the code, and the form says what to do", async () => {
    auth.setMemberPassword.mockResolvedValueOnce("needs_code");
    expect(await setPasswordAction(IDLE, form(good))).toEqual({ status: "error", message: "Enter the code from your authenticator app first.", fieldErrors: {} });
  });

  it("a right code goes back to the new password page; spaces are ignored", async () => {
    await expect(verifyAppCodeAction(IDLE, form({ code: "123 456" }))).rejects.toThrow("redirect:/members/password");
    // this code step never records the session as checked for the admin pages
    expect(step.verifySecondStepCode).toHaveBeenCalledExactlyOnceWith("123456", { markSession: false });
  });

  it("the too-many message says how long to wait; only the app code step adds that a new code may be needed", async () => {
    expect(MEMBER_MESSAGES.tooMany).toBe("Too many tries. Wait 15 minutes, then try again.");
  });

  it("a wrong code says so under the code field; anything that is not 6 digits is not sent on", async () => {
    step.verifySecondStepCode.mockResolvedValueOnce("wrong");
    expect(await verifyAppCodeAction(IDLE, form({ code: "000000" }))).toMatchObject({ status: "error", message: "", fieldErrors: { code: "That code is not right. Check the app and try again." } });
    step.verifySecondStepCode.mockClear();
    expect((await verifyAppCodeAction(IDLE, form({ code: "12345" }))).fieldErrors.code).toBeTruthy();
    expect(step.verifySecondStepCode).not.toHaveBeenCalled();
  });

  it.each([
    ["too_many", "Too many tries. Wait 15 minutes, then try again. You may need to ask for a new code."],
    ["signed_out", MEMBER_MESSAGES.signedOut],
    ["try_again", MEMBER_MESSAGES.unavailable],
    ["unavailable", MEMBER_MESSAGES.unavailable],
  ])("%s shows its plain message", async (result, message) => {
    step.verifySecondStepCode.mockResolvedValueOnce(result);
    expect((await verifyAppCodeAction(IDLE, form({ code: "123456" }))).message).toBe(message);
  });
});
