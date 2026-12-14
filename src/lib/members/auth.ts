import "server-only";
import { cookies } from "next/headers";
import { connection } from "next/server";
import { cache } from "react";
import { readAdminAuthConfig, type AdminAuthConfig } from "@/lib/admin/auth-config";
import { supabaseForRequest } from "@/lib/admin/auth";
import { FAKE_SESSION_COOKIE, fakeIssueOtp, fakeSessionUser, fakeSessionValue, fakeUserByEmail, fakeVerifyOtp } from "@/lib/admin/fake-auth";
import type { FakeStore } from "@/lib/forms/backend/fake";
import { formLog } from "@/lib/forms/log";
import { getFormsRuntime } from "@/lib/forms/runtime";
import { serverNow } from "@/lib/test-clock";
import { FakeMemberData } from "./fake-data";
import { SupabaseMemberData } from "./supabase-data";
import { isMemberError, type MemberData, type MemberProfile } from "./types";

/**
 * Member sign-in with a 6 digit code sent by email, and who is signed in on
 * the member pages. It uses the same sign-in setup and session cookies as the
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

/** Step 2: the code from the email. On success the session cookies are set (HttpOnly, by the server only). */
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
    return "ok";
  }
  try {
    const supabase = await supabaseForRequest(cfg);
    const { error } = await supabase.auth.verifyOtp({ email, token: code, type: "email" });
    if (!error) return "ok";
    if (isRateLimit(error)) return "too_many";
    // otp_expired (403 "Token has expired or is invalid") covers a wrong code too
    if (error.code === "otp_expired" || error.code === "validation_failed" || error.status === 403 || error.status === 400) return "invalid";
    return "unavailable";
  } catch {
    return "unavailable";
  }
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
