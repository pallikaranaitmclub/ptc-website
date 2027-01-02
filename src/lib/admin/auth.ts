import "server-only";
import { createServerClient } from "@supabase/ssr";
import type { SupabaseClient } from "@supabase/supabase-js";
import { cookies } from "next/headers";
import { connection } from "next/server";
import { cache } from "react";
import { DOOR_TIMEOUT_MS, fetchWithTimeout } from "@/lib/forms/backend/supabase";
import type { FakeStore } from "@/lib/forms/backend/fake";
import { formLog } from "@/lib/forms/log";
import { getFormsRuntime } from "@/lib/forms/runtime";
import { serverNow } from "@/lib/test-clock";
import type { TurnstileAction } from "@/lib/forms/turnstile";
import { readAdminAuthConfig, sessionCookieOptions, type AdminAuthConfig } from "./auth-config";
import {
  FAKE_SESSION_COOKIE,
  fakeCheckPassword,
  fakePasswordChangeAllowed,
  fakeRecoveryToken,
  fakeRecoveryUser,
  fakeSession,
  fakeSessionValue,
  fakeSetPassword,
  fakeUserByEmail,
} from "./fake-auth";
import { fakeIsAdmin, fakeSecondStepState, fakeStepOf } from "./fake-second-step";
import { hasPasswordSignIn, isRecentRecovery, RECOVERY_COOKIE, RECOVERY_MAX_AGE_SECONDS, recoveryCookieKey, recoveryCookieValid, recoveryCookieValue } from "./recovery";
import { FakeAdminData } from "./fake-data";
import { readSecondStepState, SupabaseAdminData, toAdminError } from "./supabase-data";
import type { AdminData, SecondStepState } from "./types";

/**
 * Who is signed in, and the admin sign-in actions, for both kinds of sign-in
 * (auth-config.ts). With Supabase the session lives in cookies managed by
 * @supabase/ssr (https://supabase.com/docs/guides/auth/server-side/nextjs);
 * identity comes from auth.getClaims(), which verifies the token, never from
 * getSession(). Admin rights come from public.is_admin() through RLS, and
 * only for a session signed in with the password (recovery.ts,
 * hasPasswordSignIn): a member's email code signs in the same login but never
 * opens /admin. An admin with two-step sign-in is an admin only in a session
 * that also passed the authenticator app code (secondStepGate below).
 */

export type SignedInUser = { id: string; email: string | null };

export type AdminContext =
  | { state: "not_configured" }
  | { state: "signed_out" }
  /** Could not check (database or network down). Shown as a plain "try again" message. */
  | { state: "unavailable" }
  | { state: "not_admin"; user: SignedInUser }
  /** Signed in with a member email code or a reset link, not the admin password: is_admin() is not even asked. */
  | { state: "needs_password"; user: SignedInUser }
  /** The login has an authenticator app and this session has not passed its code yet. */
  | { state: "needs_second_step"; user: SignedInUser }
  /** An admin who has to set up (or finish setting up) two-step sign-in before the admin pages open. */
  | { state: "needs_setup"; user: SignedInUser }
  /** An admin whose authenticator app is set up and waits for another admin to confirm it. */
  | { state: "awaiting_confirmation"; user: SignedInUser }
  | { state: "admin"; user: SignedInUser; data: AdminData };

/**
 * The context with the two-step state it was worked out from: null when the
 * database does not have two-step sign-in yet, or the check never got that
 * far (signed out, no password sign-in, not available).
 */
export type AdminAccess = { ctx: AdminContext; step: SecondStepState | null };

/**
 * Where a password session of a listed admin stands with two-step sign-in
 * (public.admin_second_step_state()): "ask" means public.is_admin() decides.
 * An app that is set up always asks for its code first, through the website
 * (checked; null on a database that does not say). Without an app, an
 * admin sets one up when every admin must have one, or when one was recorded
 * before. With an app and the code passed, an admin who has nothing recorded
 * while the switch is off finishes on the setup page (needs_setup); anyone
 * else whose app is not the recorded one waits for another admin.
 */
export function secondStepGate(step: SecondStepState): "not_admin" | "needs_second_step" | "needs_setup" | "awaiting_confirmation" | "ask" {
  if (!step.listed) return "not_admin";
  if (!step.hasVerifiedFactor) return step.required || step.recorded ? "needs_setup" : "ask";
  // the code step again for a session the website has not checked the code for (or not in the last 30 days)
  if (!step.aal2 || step.checked === false) return "needs_second_step";
  if (step.confirmed) return "ask";
  return step.required || step.recorded ? "awaiting_confirmation" : "needs_setup";
}

function config(): AdminAuthConfig | null {
  try {
    return readAdminAuthConfig(process.env);
  } catch {
    formLog("error", "admin_auth_refused", {});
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

/** A Supabase client for this request with the admin's session cookies. Never shared between requests. */
export async function supabaseForRequest(cfg: { url: string; anonKey: string }): Promise<SupabaseClient> {
  const store = await cookies();
  return createServerClient(cfg.url, cfg.anonKey, {
    cookieOptions: sessionCookieOptions(),
    cookies: {
      getAll: () => store.getAll(),
      setAll(list) {
        // Server Components cannot set cookies; the proxy refreshes the session instead.
        try {
          for (const { name, value, options } of list) store.set(name, value, options);
        } catch {}
      },
    },
    global: { fetch: fetchWithTimeout(DOOR_TIMEOUT_MS) },
  });
}

async function readAccess(): Promise<AdminAccess> {
  // Always per request: never prerender or cache an admin answer
  // (node_modules/next/dist/docs/01-app/03-api-reference/04-functions/connection.md).
  await connection();
  const cfg = config();
  if (!cfg) return { ctx: { state: "not_configured" }, step: null };

  if (cfg.kind === "fake") {
    const store = fakeStore();
    if (!store) return { ctx: { state: "not_configured" }, step: null };
    const session = fakeSession(cfg.signingKey, (await cookies()).get(FAKE_SESSION_COOKIE)?.value);
    if (!session) return { ctx: { state: "signed_out" }, step: null };
    const user = { id: session.user.id, email: session.user.email };
    if (!hasPasswordSignIn(session)) return { ctx: { state: "needs_password", user }, step: null };
    const caller = fakeStepOf(store.state, user.id, passedSecondStep(session), session.sessionId, serverNow());
    const step = fakeSecondStepState(store.state, user.id, caller);
    const gate = secondStepGate(step);
    if (gate !== "ask") return { ctx: { state: gate, user }, step };
    if (!fakeIsAdmin(store.state, user.id, caller)) return { ctx: { state: "not_admin", user }, step };
    // The admin data is made only here, for an admin.
    return { ctx: { state: "admin", user, data: new FakeAdminData(store, user.id, () => serverNow(), undefined, caller) }, step };
  }

  try {
    const supabase = await supabaseForRequest(cfg);
    const { data: claims, error } = await supabase.auth.getClaims();
    const sub = claims?.claims?.sub;
    if (error || typeof sub !== "string") return { ctx: { state: "signed_out" }, step: null };
    const email = typeof claims?.claims?.email === "string" ? claims.claims.email : null;
    const user = { id: sub, email };
    if (!hasPasswordSignIn(claims?.claims as { amr?: unknown } | undefined)) return { ctx: { state: "needs_password", user }, step: null };
    // null: the database does not have two-step sign-in yet, so is_admin() decides alone, as before.
    const step = await readSecondStepState(supabase);
    const gate = step ? secondStepGate(step) : "ask";
    if (gate !== "ask") return { ctx: { state: gate, user }, step };
    const { data: isAdmin, error: adminError } = await supabase.rpc("is_admin");
    if (adminError) throw toAdminError(adminError);
    if (isAdmin !== true) return { ctx: { state: "not_admin", user }, step };
    // The admin data is made only here, for an admin.
    return { ctx: { state: "admin", user, data: new SupabaseAdminData(supabase, sub) }, step };
  } catch {
    formLog("error", "admin_check_failed", {});
    return { ctx: { state: "unavailable" }, step: null };
  }
}

/**
 * Did this session pass the authenticator app code? The token says so: aal
 * is aal2 and amr lists totp. A token without aal counts as aal1.
 */
export function passedSecondStep(claims: { aal?: unknown; amr?: unknown } | null | undefined): boolean {
  if (claims?.aal !== "aal2" || !Array.isArray(claims.amr)) return false;
  return claims.amr.some((entry: unknown) => entry === "totp" || (typeof entry === "object" && entry !== null && (entry as { method?: unknown }).method === "totp"));
}

/** Read once per request (React cache): the layout, the page and its parts share it. */
export const getAdminAccess = cache(readAccess);

export const getAdminContext = cache(async (): Promise<AdminContext> => (await getAdminAccess()).ctx);

/** For Server Actions: always a fresh check, never a cached one. */
export async function getAdminContextForAction(): Promise<AdminContext> {
  return (await readAccess()).ctx;
}

/** For Server Actions that need the two-step state too: always a fresh check. */
export function getAdminAccessForAction(): Promise<AdminAccess> {
  return readAccess();
}

export type SignInResult = "ok" | "invalid" | "too_many" | "captcha" | "unavailable";

/**
 * Checks a Turnstile token for the fake sign-in, the way the public forms do
 * (Cloudflare's test keys in tests and local runs). With the real database the
 * token goes to Supabase Auth instead, which checks it when CAPTCHA protection
 * is on (README, "The admin pages"); a token can be used only once.
 */
async function fakeTurnstileOk(token: string, action: TurnstileAction): Promise<boolean> {
  try {
    const runtime = getFormsRuntime();
    return runtime.ok ? await runtime.verifyTurnstile(token, null, action) : false;
  } catch {
    return false;
  }
}

/** Supabase Auth refused the CAPTCHA token (https://supabase.com/docs/guides/auth/debugging/error-codes). */
const isCaptchaError = (error: { code?: string; message?: string }) =>
  error.code === "captcha_failed" || /captcha/i.test(error.message ?? "");

/** Email and password, for the admin sign-in and (action member_login) the member sign-in: it is the same login. */
export async function signIn(email: string, password: string, captchaToken: string, action: TurnstileAction = "admin_login"): Promise<SignInResult> {
  const cfg = config();
  if (!cfg) return "unavailable";
  // No token: refuse without asking Auth at all.
  if (!captchaToken) return "captcha";
  if (cfg.kind === "fake") {
    if (!(await fakeTurnstileOk(captchaToken, action))) return "captcha";
    const user = fakeCheckPassword(email, password);
    if (!user) return "invalid";
    (await cookies()).set(FAKE_SESSION_COOKIE, fakeSessionValue(cfg.signingKey, user.id, "password", serverNow()), {
      httpOnly: true,
      sameSite: "lax",
      path: "/",
      secure: false,
    });
    return "ok";
  }
  try {
    const supabase = await supabaseForRequest(cfg);
    const { error } = await supabase.auth.signInWithPassword({ email, password, options: { captchaToken } });
    if (!error) return "ok";
    if (isCaptchaError(error)) return "captcha";
    if (error.status === 429 || error.code === "over_request_rate_limit") return "too_many";
    if (error.status === 400 || error.code === "invalid_credentials" || error.code === "email_not_confirmed") return "invalid";
    return "unavailable";
  } catch {
    return "unavailable";
  }
}

export async function signOut(): Promise<void> {
  const cfg = config();
  if (!cfg) return;
  if (cfg.kind === "fake") {
    (await cookies()).delete(FAKE_SESSION_COOKIE);
    return;
  }
  try {
    const supabase = await supabaseForRequest(cfg);
    await supabase.auth.signOut();
  } catch {
    formLog("warn", "admin_sign_out_failed", {});
  }
}

export type ResetRequestResult = "sent" | "captcha";

/**
 * Sends the reset email if the address has a login. The caller shows the
 * same neutral message whether or not it has, so nobody can find out which
 * emails have logins. Only a missing or refused Turnstile token is reported
 * (Auth checks it before looking at the email).
 */
export async function requestPasswordReset(email: string, confirmUrl: string, captchaToken: string): Promise<ResetRequestResult> {
  if (!captchaToken) return "captcha";
  const cfg = config();
  if (!cfg) return "sent";
  if (cfg.kind === "fake") {
    if (!(await fakeTurnstileOk(captchaToken, "admin_reset"))) return "captcha";
    const user = fakeUserByEmail(email);
    const store = fakeStore();
    if (!user || !store) return "sent";
    // The fake "sends" the email into the fake outbox, like the form alerts.
    store.state.outbox.push({
      to: user.email,
      from: "auth@example.com",
      subject: "Reset your password",
      text: `/admin/auth/confirm?token_hash=${encodeURIComponent(fakeRecoveryToken(cfg.signingKey, user.id))}&type=recovery`,
    });
    store.persist();
    return "sent";
  }
  try {
    const supabase = await supabaseForRequest(cfg);
    const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo: confirmUrl, captchaToken });
    if (error && isCaptchaError(error)) return "captcha";
  } catch {
    formLog("warn", "admin_reset_request_failed", {});
  }
  return "sent";
}

/**
 * The link in the reset email. Supports the token_hash link
 * (https://supabase.com/docs/guides/auth/passwords, verifyOtp type recovery)
 * and the PKCE code link (exchangeCodeForSession). True when it signed the
 * person in so they can choose a new password.
 */
export async function confirmRecovery(params: { tokenHash: string | null; type: string | null; code: string | null }): Promise<boolean> {
  const cfg = config();
  if (!cfg) return false;
  if (cfg.kind === "fake") {
    const user = params.tokenHash && params.type === "recovery" ? fakeRecoveryUser(cfg.signingKey, params.tokenHash) : null;
    if (!user) return false;
    (await cookies()).set(FAKE_SESSION_COOKIE, fakeSessionValue(cfg.signingKey, user.id, "recovery", serverNow()), {
      httpOnly: true,
      sameSite: "lax",
      path: "/",
    });
    await setRecoveryCookie(user.id, serverNow().getTime());
    return true;
  }
  try {
    const supabase = await supabaseForRequest(cfg);
    let userId: unknown = null;
    if (params.tokenHash && params.type === "recovery") {
      const { data, error } = await supabase.auth.verifyOtp({ type: "recovery", token_hash: params.tokenHash });
      if (!error) userId = data?.user?.id;
    } else if (params.code) {
      const { data, error } = await supabase.auth.exchangeCodeForSession(params.code);
      if (!error) userId = data?.user?.id;
    }
    if (typeof userId !== "string") return false;
    await setRecoveryCookie(userId, Date.now());
    return true;
  } catch {
    formLog("warn", "admin_recovery_failed", {});
  }
  return false;
}

/** HttpOnly, SameSite Lax, Secure in production, only sent to /admin, gone after 15 minutes. */
function recoveryCookieOptions(maxAge: number) {
  return { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/admin", maxAge } as const;
}

/** After a reset link worked: the signed cookie that /admin/reset needs (recovery.ts). */
async function setRecoveryCookie(userId: string, nowMs: number): Promise<void> {
  const key = recoveryCookieKey(process.env);
  if (!key) {
    formLog("error", "admin_recovery_cookie_no_secret", {});
    return;
  }
  (await cookies()).set(RECOVERY_COOKIE, recoveryCookieValue(key, userId, nowMs), recoveryCookieOptions(RECOVERY_MAX_AGE_SECONDS));
}

async function clearRecoveryCookie(): Promise<void> {
  (await cookies()).set(RECOVERY_COOKIE, "", recoveryCookieOptions(0));
}

async function hasRecoveryCookie(key: string, userId: string, nowMs: number): Promise<boolean> {
  return recoveryCookieValid(key, (await cookies()).get(RECOVERY_COOKIE)?.value, userId, nowMs);
}

/** needs_code: the reset link is good, and the login has an authenticator app whose code this session has not passed yet. */
export type RecoveryState = "ok" | "needs_code" | "expired" | "signed_out" | "unavailable";

/**
 * May this session choose a new password? Only a sign-in from a reset link
 * in the last 15 minutes may (recovery.ts): the amr says so, and the signed
 * cookie /admin/auth/confirm set for this user is there. A member's email
 * code gives the same amr "otp" but no cookie. A normal signed-in session may
 * not either: an admin who wants a new password uses "Forgot password".
 */
export async function recoverySessionState(): Promise<RecoveryState> {
  await connection(); // per request, never prerendered
  const cfg = config();
  if (!cfg) return "unavailable";
  const key = recoveryCookieKey(process.env);
  if (!key) return "unavailable";
  if (cfg.kind === "fake") {
    const session = fakeSession(cfg.signingKey, (await cookies()).get(FAKE_SESSION_COOKIE)?.value);
    if (!session) return "signed_out";
    const now = serverNow().getTime();
    if (!isRecentRecovery(session, now) || !(await hasRecoveryCookie(key, session.user.id, now))) return "expired";
    const store = fakeStore();
    if (!store) return "unavailable";
    return fakePasswordChangeAllowed(store.state, session) ? "ok" : "needs_code";
  }
  try {
    const supabase = await supabaseForRequest(cfg);
    const { data, error } = await supabase.auth.getClaims();
    const sub = data?.claims?.sub;
    if (error || typeof sub !== "string") return "signed_out";
    const now = Date.now();
    if (!isRecentRecovery(data?.claims as { amr?: unknown } | undefined, now) || !(await hasRecoveryCookie(key, sub, now))) return "expired";
    const code = await appCodeNeeded(supabase, data?.claims as { aal?: unknown } | undefined);
    return code === "no" ? "ok" : code === "yes" ? "needs_code" : "unavailable";
  } catch {
    return "unavailable";
  }
}

/**
 * Must this session pass the authenticator app code before it may change the
 * password? Yes when the login has an app that is set up and the session has
 * not passed its code (token aal below aal2). Supabase Auth refuses the
 * change itself in that case (insufficient_aal); asking first lets the page
 * show the code step. The apps come from auth.mfa.listFactors(), which reads
 * the user from Auth (node_modules/@supabase/auth-js, GoTrueClient._listFactors).
 */
export async function appCodeNeeded(supabase: SupabaseClient, claims: { aal?: unknown } | null | undefined): Promise<"yes" | "no" | "unavailable"> {
  if (claims?.aal === "aal2") return "no";
  const { data, error } = await supabase.auth.mfa.listFactors();
  if (error || !data) return "unavailable";
  return data.all.some((f) => f.status === "verified") ? "yes" : "no";
}

export type UpdatePasswordResult = "ok" | "needs_code" | "signed_out" | "expired" | "weak" | "same" | "unavailable";

/**
 * Sets a new password for whoever opened a reset link in the last 15 minutes
 * (also a non-admin: it is their own login), then uses up the reset cookie.
 * The caller then signs the person out: the reset session is not a password
 * sign-in, so it does not open /admin.
 */
export async function updatePassword(password: string): Promise<UpdatePasswordResult> {
  const cfg = config();
  if (!cfg) return "unavailable";
  const state = await recoverySessionState();
  if (state !== "ok") return state;
  if (cfg.kind === "fake") {
    const session = fakeSession(cfg.signingKey, (await cookies()).get(FAKE_SESSION_COOKIE)?.value);
    const store = fakeStore();
    if (!session) return "signed_out";
    // As Supabase Auth: a login with an authenticator app changes its password only after the code.
    if (!store || !fakePasswordChangeAllowed(store.state, session)) return "needs_code";
    fakeSetPassword(session.user.id, password);
    await clearRecoveryCookie();
    return "ok";
  }
  try {
    const supabase = await supabaseForRequest(cfg);
    const { error } = await supabase.auth.updateUser({ password });
    if (!error) {
      await clearRecoveryCookie();
      return "ok";
    }
    if (error.code === "insufficient_aal") return "needs_code";
    if (error.code === "same_password") return "same";
    if (error.code === "weak_password") return "weak";
    return "unavailable";
  } catch {
    return "unavailable";
  }
}
