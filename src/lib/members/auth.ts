import "server-only";
import { cookies } from "next/headers";
import { connection } from "next/server";
import { cache } from "react";
import { readAdminAuthConfig, type AdminAuthConfig } from "@/lib/admin/auth-config";
import { appCodeNeeded, signIn, supabaseForRequest, type SignInResult } from "@/lib/admin/auth";
import { FAKE_SESSION_COOKIE, fakeIssueOtp, fakePasswordChangeAllowed, fakeSession, fakeSessionUser, fakeSessionValue, fakeSetPassword, fakeUserByEmail, fakeVerifyOtp } from "@/lib/admin/fake-auth";
import { isRecentRecovery, RECOVERY_MAX_AGE_SECONDS, recoveryCookieValid, recoveryCookieValue } from "@/lib/admin/recovery";
import type { FakeStore } from "@/lib/forms/backend/fake";
import { formLog } from "@/lib/forms/log";
import { getFormsRuntime } from "@/lib/forms/runtime";
import { serverNow } from "@/lib/test-clock";
import { FakeMemberData } from "./fake-data";
import { SupabaseMemberData } from "./supabase-data";
import { isMemberError, type MemberData, type MemberProfile } from "./types";

/**
 * Member sign-in with email and password, the 6 digit email code that lets a
 * member set or reset that password, and who is signed in on the member pages. It uses the same sign-in setup and session cookies as the
 * admin pages (src/lib/admin/auth-config.ts, auth.ts): Supabase Auth with
 * cookie sessions, or the fake sign-in in tests and local runs. There is no
 * sign-up: Auth is always asked with shouldCreateUser false, so only logins
 * ExCom created can get a code
 * (https://supabase.com/docs/guides/auth/auth-email-passwordless, "With OTP").
 */

export type MemberUser = { id: string; email: string | null };

export type MemberContext =
  | { state: "not_configured" }
  | { state: "signed_out" }
  | { state: "unavailable" }
  | { state: "not_linked"; user: MemberUser }
  | { state: "member"; user: MemberUser; profile: MemberProfile; data: MemberData };

function config(): AdminAuthConfig | null {
  try {
    return readAdminAuthConfig(process.env);
  } catch {
    formLog("error", "member_auth_refused", {});
    return null;
  }
}

function fakeStore(): FakeStore | null {
  try {
    const runtime = getFormsRuntime();
    if (!runtime.ok || runtime.config.backend !== "fake") return null;
    return (runtime.backend as { fakeStore?: FakeStore }).fakeStore ?? null;
  } catch {
    return null;
  }
}

/** The fake checks the Turnstile token the way the public forms do (Cloudflare's test keys). */
async function fakeTurnstileOk(token: string): Promise<boolean> {
  try {
    const runtime = getFormsRuntime();
    return runtime.ok ? await runtime.verifyTurnstile(token, null, "member_login") : false;
  } catch {
    return false;
  }
}

type AuthErr = { code?: string; status?: number; message?: string };

/** Supabase Auth error codes: https://supabase.com/docs/guides/auth/debugging/error-codes */
const isCaptchaError = (e: AuthErr) => e.code === "captcha_failed" || /captcha/i.test(e.message ?? "");
const isRateLimit = (e: AuthErr) => e.status === 429 || e.code === "over_request_rate_limit" || e.code === "over_email_send_rate_limit";
/** shouldCreateUser false and no such login: 422 otp_disabled "Signups not allowed for otp". */
const isNoLogin = (e: AuthErr) => e.code === "otp_disabled" || e.code === "signup_disabled" || e.code === "user_not_found";

export type CodeRequestResult = "sent" | "unknown_email" | "captcha" | "too_many" | "unavailable";

/** The usual sign-in: email and password. Refused without a Turnstile token. */
export function signInMember(email: string, password: string, captchaToken: string): Promise<SignInResult> {
  return signIn(email, password, captchaToken, "member_login");
}

/** Step 1: send a sign-in code to this email if it has a login. Refused without a Turnstile token. */
export async function requestMemberCode(email: string, captchaToken: string): Promise<CodeRequestResult> {
  // No token: refuse without asking Auth at all.
  if (!captchaToken) return "captcha";
  const cfg = config();
  if (!cfg) return "unavailable";
  if (cfg.kind === "fake") {
    if (!(await fakeTurnstileOk(captchaToken))) return "captcha";
    const user = fakeUserByEmail(email);
    const store = fakeStore();
    if (!store) return "unavailable";
    if (!user) return "unknown_email";
    // The fake "sends" the email into the fake outbox, like the form alerts.
    const code = fakeIssueOtp(user.id, serverNow());
    store.state.outbox.push({
      to: user.email,
      from: "auth@example.com",
      subject: "Your sign-in code",
      text: `Your code for the club website is ${code}. It works once, for one hour.`,
    });
    store.persist();
    return "sent";
  }
  try {
    const supabase = await supabaseForRequest(cfg);
    const { error } = await supabase.auth.signInWithOtp({ email, options: { shouldCreateUser: false, captchaToken } });
    if (!error) return "sent";
    if (isCaptchaError(error)) return "captcha";
    if (isNoLogin(error)) return "unknown_email";
    if (isRateLimit(error)) return "too_many";
    formLog("warn", "member_code_request_failed", { code: error.code ?? null });
    return "unavailable";
  } catch {
    formLog("warn", "member_code_request_failed", {});
    return "unavailable";
  }
}

export type VerifyCodeResult = "ok" | "invalid" | "too_many" | "unavailable";

/** Step 2: the code from the email. On success the session cookies are set (HttpOnly, by the server only), and for 15 minutes the member may choose a password. */
export async function verifyMemberCode(email: string, code: string): Promise<VerifyCodeResult> {
  const cfg = config();
  if (!cfg) return "unavailable";
  if (cfg.kind === "fake") {
    const user = fakeVerifyOtp(email, code, serverNow());
    if (!user) return "invalid";
    (await cookies()).set(FAKE_SESSION_COOKIE, fakeSessionValue(cfg.signingKey, user.id, "otp", serverNow()), {
      httpOnly: true,
      sameSite: "lax",
      path: "/",
      secure: false,
    });
    await setPasswordGrant(user.id, serverNow().getTime());
    return "ok";
  }
  try {
    const supabase = await supabaseForRequest(cfg);
    const { data, error } = await supabase.auth.verifyOtp({ email, token: code, type: "email" });
    if (!error) {
      if (data.user?.id) await setPasswordGrant(data.user.id, Date.now());
      return "ok";
    }
    if (isRateLimit(error)) return "too_many";
    // otp_expired (403 "Token has expired or is invalid") covers a wrong code too
    if (error.code === "otp_expired" || error.code === "validation_failed" || error.status === 403 || error.status === 400) return "invalid";
    return "unavailable";
  } catch {
    return "unavailable";
  }
}

/**
 * The password grant: a signed cookie for this login, set when an email code
 * worked, good for 15 minutes and used once. Choosing a password needs it and
 * a session signed in by code just now (its amr), so a session left open or
 * signed in with the old password cannot change the password. It is built like
 * the admin reset cookie (src/lib/admin/recovery.ts) with its own key, so
 * neither works in place of the other.
 */
export const PASSWORD_GRANT_COOKIE = "ptc-member-password";

function grantKey(): string | null {
  const secret = process.env.FORMS_GATE_SECRET?.trim();
  return secret ? `ptc-member-password:${secret}` : null;
}

const grantOptions = (maxAge: number) => ({ httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/members", maxAge }) as const;

async function setPasswordGrant(userId: string, nowMs: number): Promise<void> {
  const key = grantKey();
  if (!key) {
    formLog("error", "member_password_grant_no_secret", {});
    return;
  }
  (await cookies()).set(PASSWORD_GRANT_COOKIE, recoveryCookieValue(key, userId, nowMs), grantOptions(RECOVERY_MAX_AGE_SECONDS));
}

/**
 * What /members/password shows: the email code first, or the new password
 * form. app_code comes between the two for a login with an authenticator app
 * (two-step sign-in): its code first, then the new password.
 */
export type PasswordStep = { step: "code" | "app_code" | "password"; email: string | null } | { step: "unavailable" };

export async function memberPasswordStep(): Promise<PasswordStep> {
  await connection();
  const cfg = config();
  const key = grantKey();
  if (!cfg || !key) return { step: "unavailable" };
  const store = await cookies();
  let userId: string;
  let email: string | null;
  let session: { amr?: unknown };
  let now: number;
  /** Asked only once the email code step is done: must the authenticator app code come first? */
  let appCode: () => Promise<"yes" | "no" | "unavailable">;
  if (cfg.kind === "fake") {
    const fake = fakeSession(cfg.signingKey, store.get(FAKE_SESSION_COOKIE)?.value);
    if (!fake) return { step: "code", email: null };
    ({ id: userId, email } = fake.user);
    session = fake;
    now = serverNow().getTime();
    appCode = async () => {
      const fakeState = fakeStore()?.state;
      return !fakeState ? "unavailable" : fakePasswordChangeAllowed(fakeState, fake) ? "no" : "yes";
    };
  } else {
    try {
      const supabase = await supabaseForRequest(cfg);
      const { data, error } = await supabase.auth.getClaims();
      const claims = data?.claims;
      if (error || typeof claims?.sub !== "string") return { step: "code", email: null };
      userId = claims.sub;
      email = typeof claims.email === "string" ? claims.email : null;
      session = claims;
      now = Date.now();
      appCode = () => appCodeNeeded(supabase, claims);
    } catch {
      formLog("error", "member_password_check_failed", {});
      return { step: "unavailable" };
    }
  }
  const granted = isRecentRecovery(session, now) && recoveryCookieValid(key, store.get(PASSWORD_GRANT_COOKIE)?.value, userId, now);
  if (!granted) return { step: "code", email };
  try {
    const needed = await appCode();
    if (needed === "unavailable") return { step: "unavailable" };
    return { step: needed === "yes" ? "app_code" : "password", email };
  } catch {
    formLog("error", "member_password_check_failed", {});
    return { step: "unavailable" };
  }
}

export type SetPasswordResult = "ok" | "needs_code" | "expired" | "weak" | "same" | "unavailable";

/** Saves the signed-in member's new password and uses up the grant. They stay signed in on this device. */
export async function setMemberPassword(password: string): Promise<SetPasswordResult> {
  const current = await memberPasswordStep();
  if (current.step === "unavailable") return "unavailable";
  if (current.step === "app_code") return "needs_code";
  if (current.step !== "password") return "expired";
  const cfg = config();
  if (!cfg) return "unavailable";
  const store = await cookies();
  if (cfg.kind === "fake") {
    const user = fakeSessionUser(cfg.signingKey, store.get(FAKE_SESSION_COOKIE)?.value);
    if (!user) return "expired";
    fakeSetPassword(user.id, password);
  } else {
    try {
      const supabase = await supabaseForRequest(cfg);
      const { error } = await supabase.auth.updateUser({ password });
      if (error?.code === "insufficient_aal") return "needs_code";
      if (error?.code === "same_password") return "same";
      if (error?.code === "weak_password") return "weak";
      if (error) {
        formLog("warn", "member_password_save_failed", { code: error.code ?? null });
        return "unavailable";
      }
    } catch {
      formLog("warn", "member_password_save_failed", {});
      return "unavailable";
    }
  }
  store.set(PASSWORD_GRANT_COOKIE, "", grantOptions(0));
  return "ok";
}

async function readMemberContext(): Promise<MemberContext> {
  // Always per request: never prerender or cache a member answer.
  await connection();
  const cfg = config();
  if (!cfg) return { state: "not_configured" };

  let user: MemberUser;
  let data: MemberData;
  if (cfg.kind === "fake") {
    const store = fakeStore();
    if (!store) return { state: "not_configured" };
    const fake = fakeSessionUser(cfg.signingKey, (await cookies()).get(FAKE_SESSION_COOKIE)?.value);
    if (!fake) return { state: "signed_out" };
    user = { id: fake.id, email: fake.email };
    data = new FakeMemberData(store, fake.id, () => serverNow());
  } else {
    try {
      const supabase = await supabaseForRequest(cfg);
      const { data: claims, error } = await supabase.auth.getClaims();
      const sub = claims?.claims?.sub;
      if (error || typeof sub !== "string") return { state: "signed_out" };
      user = { id: sub, email: typeof claims?.claims?.email === "string" ? claims.claims.email : null };
      data = new SupabaseMemberData(supabase);
    } catch {
      formLog("error", "member_check_failed", {});
      return { state: "unavailable" };
    }
  }

  try {
    const profile = await data.myProfile();
    return profile ? { state: "member", user, profile, data } : { state: "not_linked", user };
  } catch (e) {
    if (isMemberError(e) && e.code === "signed_out") return { state: "signed_out" };
    formLog("error", "member_profile_read_failed", {});
    return { state: "unavailable" };
  }
}

/** Read once per request (React cache): the page and its parts share it. */
export const getMemberContext = cache(readMemberContext);

/** For Server Actions: always a fresh check, never a cached one. */
export function getMemberContextForAction(): Promise<MemberContext> {
  return readMemberContext();
}
