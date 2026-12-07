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
  fakeRecoveryToken,
  fakeRecoveryUser,
  fakeSession,
  fakeSessionUser,
  fakeSessionValue,
  fakeSetPassword,
  fakeUserByEmail,
} from "./fake-auth";
import { isRecentRecovery } from "./recovery";
import { FakeAdminData } from "./fake-data";
import { SupabaseAdminData } from "./supabase-data";
import type { AdminData } from "./types";

/**
 * Who is signed in, and the admin sign-in actions, for both kinds of sign-in
 * (auth-config.ts). With Supabase the session lives in cookies managed by
 * @supabase/ssr (https://supabase.com/docs/guides/auth/server-side/nextjs);
 * identity comes from auth.getClaims(), which verifies the token, never from
 * getSession(). Admin rights come from public.is_admin() through RLS.
 */

export type SignedInUser = { id: string; email: string | null };

export type AdminContext =
  | { state: "not_configured" }
  | { state: "signed_out" }
  /** Could not check (database or network down). Shown as a plain "try again" message. */
  | { state: "unavailable" }
  | { state: "not_admin"; user: SignedInUser }
  | { state: "admin"; user: SignedInUser; data: AdminData };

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

async function readContext(): Promise<AdminContext> {
  // Always per request: never prerender or cache an admin answer
  // (node_modules/next/dist/docs/01-app/03-api-reference/04-functions/connection.md).
  await connection();
  const cfg = config();
  if (!cfg) return { state: "not_configured" };

  if (cfg.kind === "fake") {
    const store = fakeStore();
    if (!store) return { state: "not_configured" };
    const user = fakeSessionUser(cfg.signingKey, (await cookies()).get(FAKE_SESSION_COOKIE)?.value);
    if (!user) return { state: "signed_out" };
    const data = new FakeAdminData(store, user.id, () => serverNow());
    const signedIn = { id: user.id, email: user.email };
    return (await data.isAdmin()) ? { state: "admin", user: signedIn, data } : { state: "not_admin", user: signedIn };
  }

  try {
    const supabase = await supabaseForRequest(cfg);
    const { data: claims, error } = await supabase.auth.getClaims();
    const sub = claims?.claims?.sub;
    if (error || typeof sub !== "string") return { state: "signed_out" };
    const email = typeof claims?.claims?.email === "string" ? claims.claims.email : null;
    const data = new SupabaseAdminData(supabase, sub);
    const user = { id: sub, email };
    return (await data.isAdmin()) ? { state: "admin", user, data } : { state: "not_admin", user };
  } catch {
    formLog("error", "admin_check_failed", {});
    return { state: "unavailable" };
  }
}

/** Read once per request (React cache): the layout, the page and its parts share it. */
export const getAdminContext = cache(readContext);

/** For Server Actions: always a fresh check, never a cached one. */
export function getAdminContextForAction(): Promise<AdminContext> {
  return readContext();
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

export async function signIn(email: string, password: string, captchaToken: string): Promise<SignInResult> {
  const cfg = config();
  if (!cfg) return "unavailable";
  // No token: refuse without asking Auth at all.
  if (!captchaToken) return "captcha";
  if (cfg.kind === "fake") {
    if (!(await fakeTurnstileOk(captchaToken, "admin_login"))) return "captcha";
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
    return true;
  }
  try {
    const supabase = await supabaseForRequest(cfg);
    if (params.tokenHash && params.type === "recovery") {
      const { error } = await supabase.auth.verifyOtp({ type: "recovery", token_hash: params.tokenHash });
      return !error;
    }
    if (params.code) {
      const { error } = await supabase.auth.exchangeCodeForSession(params.code);
      return !error;
    }
  } catch {
    formLog("warn", "admin_recovery_failed", {});
  }
  return false;
}

export type RecoveryState = "ok" | "expired" | "signed_out" | "unavailable";

/**
 * May this session choose a new password? Only a sign-in from a reset link
 * in the last 15 minutes may (recovery.ts). A normal signed-in session may
 * not: an admin who wants a new password uses "Forgot password".
 */
export async function recoverySessionState(): Promise<RecoveryState> {
  await connection(); // per request, never prerendered
  const cfg = config();
  if (!cfg) return "unavailable";
  if (cfg.kind === "fake") {
    const session = fakeSession(cfg.signingKey, (await cookies()).get(FAKE_SESSION_COOKIE)?.value);
    if (!session) return "signed_out";
    return isRecentRecovery(session, serverNow().getTime()) ? "ok" : "expired";
  }
  try {
    const supabase = await supabaseForRequest(cfg);
    const { data, error } = await supabase.auth.getClaims();
    if (error || typeof data?.claims?.sub !== "string") return "signed_out";
    return isRecentRecovery(data.claims as { amr?: unknown }, Date.now()) ? "ok" : "expired";
  } catch {
    return "unavailable";
  }
}

export type UpdatePasswordResult = "ok" | "signed_out" | "expired" | "weak" | "same" | "unavailable";

/** Sets a new password for whoever opened a reset link in the last 15 minutes (also a non-admin: it is their own login). */
export async function updatePassword(password: string): Promise<UpdatePasswordResult> {
  const cfg = config();
  if (!cfg) return "unavailable";
  const state = await recoverySessionState();
  if (state !== "ok") return state;
  if (cfg.kind === "fake") {
    const user = fakeSessionUser(cfg.signingKey, (await cookies()).get(FAKE_SESSION_COOKIE)?.value);
    if (!user) return "signed_out";
    fakeSetPassword(user.id, password);
    return "ok";
  }
  try {
    const supabase = await supabaseForRequest(cfg);
    const { error } = await supabase.auth.updateUser({ password });
    if (!error) return "ok";
    if (error.code === "same_password") return "same";
    if (error.code === "weak_password") return "weak";
    return "unavailable";
  } catch {
    return "unavailable";
  }
}
