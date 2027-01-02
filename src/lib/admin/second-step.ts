import "server-only";
import { cookies } from "next/headers";
import { formLog } from "@/lib/forms/log";
import type { FakeStore } from "@/lib/forms/backend/fake";
import { getFormsRuntime } from "@/lib/forms/runtime";
import { serverNow } from "@/lib/test-clock";
import { getAdminAccessForAction, passedSecondStep, supabaseForRequest, type AdminAccess } from "./auth";
import { readAdminAuthConfig, type AdminAuthConfig } from "./auth-config";
import { FAKE_SESSION_COOKIE, fakeEnrollFactor, fakeFactors, fakeOtpauthUri, fakeSession, fakeUnenrollFactor, fakeVerifyFactor, type FakeMfaError } from "./fake-auth";
import { fakeConfirmOwnSecondStep } from "./fake-second-step";
import { confirmOwnSecondStep } from "./supabase-data";
import { isAdminError } from "./types";

/**
 * Two-step sign-in for admins: the code from an authenticator app, kept by
 * Supabase Auth (https://supabase.com/docs/guides/auth/auth-mfa/totp; the
 * calls are auth.mfa.enroll, challengeAndVerify, listFactors and unenroll of
 * the installed @supabase/auth-js). The fake sign-in does the same on the
 * fake store (fake-auth.ts). Nothing here logs a key, a code or what the QR
 * picture holds, and the key leaves the server only in the answer to the
 * admin who is setting up their own login.
 */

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

type AuthErr = { code?: string; status?: number };

export type CodeResult = "ok" | "wrong" | "try_again" | "too_many" | "signed_out" | "unavailable";

/**
 * What Supabase Auth answers to a code (error codes:
 * node_modules/@supabase/auth-js/dist/main/lib/error-codes.d.ts). A wrong
 * code is mfa_verification_failed. A challenge that ran out, a request from
 * another network address than the challenge, and a try the Auth hook turned
 * down all get the plain try-again message.
 */
function codeFailure(error: AuthErr): Exclude<CodeResult, "ok" | "signed_out"> {
  if (error.code === "mfa_verification_failed") return "wrong";
  if (error.code === "mfa_challenge_expired" || error.code === "mfa_ip_address_mismatch" || error.code === "mfa_verification_rejected") return "try_again";
  if (error.status === 429 || error.code === "over_request_rate_limit") return "too_many";
  return "unavailable";
}

const fakeFailure = (error: FakeMfaError): Exclude<CodeResult, "ok" | "signed_out"> => (error === "mfa_verification_failed" ? "wrong" : "unavailable");

const cleanCode = (code: string) => code.replace(/\s+/g, "");

async function setFakeSession(value: string): Promise<void> {
  (await cookies()).set(FAKE_SESSION_COOKIE, value, { httpOnly: true, sameSite: "lax", path: "/", secure: false });
}

/**
 * The code step after the password, and before a new password: checks the 6
 * digit code against the login's authenticator app. The challenge and the
 * check run in this one call. A right code makes this session one that
 * passed the code (the session cookies are replaced).
 */
export async function verifySecondStepCode(code: string): Promise<CodeResult> {
  const cfg = config();
  if (!cfg) return "unavailable";
  const given = cleanCode(code);
  if (cfg.kind === "fake") {
    const store = fakeStore();
    if (!store) return "unavailable";
    const session = fakeSession(cfg.signingKey, (await cookies()).get(FAKE_SESSION_COOKIE)?.value);
    if (!session) return "signed_out";
    const app = fakeFactors(store.state, session.user.id).find((f) => f.status === "verified");
    if (!app) return "unavailable";
    const result = fakeVerifyFactor(store, cfg.signingKey, session, app.id, given, serverNow());
    if ("error" in result) return fakeFailure(result.error);
    await setFakeSession(result.cookie);
    return "ok";
  }
  try {
    const supabase = await supabaseForRequest(cfg);
    const { data: factors, error: listError } = await supabase.auth.mfa.listFactors();
    if (listError || !factors) return listError?.status === 401 || listError?.status === 403 ? "signed_out" : "unavailable";
    const app = factors.totp[0];
    if (!app) return "unavailable";
    const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId: app.id, code: given });
    return error ? codeFailure(error) : "ok";
  } catch {
    formLog("warn", "admin_code_check_failed", {});
    return "unavailable";
  }
}

/** May this login set up an authenticator app now? A listed admin, signed in with the password, with no app set up yet. */
function maySetUp(access: AdminAccess): boolean {
  const { ctx, step } = access;
  return (ctx.state === "admin" || ctx.state === "needs_setup") && step !== null && step.listed && !step.hasVerifiedFactor;
}

export type SetupStart =
  | { ok: true; key: string; uri: string }
  | { ok: false; reason: "not_allowed" | "not_available" | "signed_out" | "unavailable" };

/**
 * Starts setting up: a new authenticator app for the signed-in admin, not
 * finished until a code from it is accepted. An unfinished app left from an
 * earlier try is removed first. Gives the key and the otpauth address the QR
 * picture is drawn from; neither is stored or logged by the website.
 */
export async function startSecondStepSetup(): Promise<SetupStart> {
  const cfg = config();
  if (!cfg) return { ok: false, reason: "unavailable" };
  const access = await getAdminAccessForAction();
  if (access.ctx.state === "signed_out") return { ok: false, reason: "signed_out" };
  if (access.ctx.state === "unavailable" || access.ctx.state === "not_configured") return { ok: false, reason: "unavailable" };
  if (access.ctx.state === "admin" && access.step === null) return { ok: false, reason: "not_available" };
  if (!maySetUp(access)) return { ok: false, reason: "not_allowed" };

  if (cfg.kind === "fake") {
    const store = fakeStore();
    const session = fakeSession(cfg.signingKey, (await cookies()).get(FAKE_SESSION_COOKIE)?.value);
    if (!store || !session) return { ok: false, reason: "unavailable" };
    for (const f of fakeFactors(store.state, session.user.id).filter((f) => f.status === "unverified")) fakeUnenrollFactor(store, session, f.id);
    const made = fakeEnrollFactor(store, session, serverNow());
    if ("error" in made) return { ok: false, reason: "unavailable" };
    return { ok: true, key: made.factor.secret, uri: fakeOtpauthUri(session.user.email, made.factor.secret) };
  }
  try {
    const supabase = await supabaseForRequest(cfg);
    const { data: factors, error: listError } = await supabase.auth.mfa.listFactors();
    if (listError || !factors) return { ok: false, reason: "unavailable" };
    for (const f of factors.all.filter((f) => f.status === "unverified")) {
      const { error } = await supabase.auth.mfa.unenroll({ factorId: f.id });
      if (error) return { ok: false, reason: "unavailable" };
    }
    const { data, error } = await supabase.auth.mfa.enroll({ factorType: "totp" });
    if (error || !data || data.type !== "totp" || !data.totp?.secret || !data.totp?.uri) return { ok: false, reason: "unavailable" };
    return { ok: true, key: data.totp.secret, uri: data.totp.uri };
  } catch {
    formLog("warn", "admin_two_step_start_failed", {});
    return { ok: false, reason: "unavailable" };
  }
}

/** on: two-step sign-in is on for this login. awaiting: set up, another admin confirms it. start_again: no app is waiting for a code. */
export type SetupFinish = "on" | "awaiting" | "wrong" | "try_again" | "too_many" | "start_again" | "not_allowed" | "signed_out" | "unavailable";

/**
 * Finishes setting up: checks the first code from the new app. A right code
 * sets the app up, and this session has then passed the code. The admin's
 * own app is recorded at once when that is allowed (recordOwnSecondStep);
 * otherwise another admin confirms it on the Team page.
 */
export async function finishSecondStepSetup(code: string): Promise<SetupFinish> {
  const cfg = config();
  if (!cfg) return "unavailable";
  const access = await getAdminAccessForAction();
  if (access.ctx.state === "signed_out") return "signed_out";
  if (access.ctx.state === "unavailable" || access.ctx.state === "not_configured") return "unavailable";
  if (!maySetUp(access)) return "not_allowed";
  const given = cleanCode(code);

  if (cfg.kind === "fake") {
    const store = fakeStore();
    const session = fakeSession(cfg.signingKey, (await cookies()).get(FAKE_SESSION_COOKIE)?.value);
    if (!store || !session) return "unavailable";
    const app = fakeFactors(store.state, session.user.id).find((f) => f.status === "unverified");
    if (!app) return "start_again";
    const result = fakeVerifyFactor(store, cfg.signingKey, session, app.id, given, serverNow());
    if ("error" in result) return fakeFailure(result.error);
    await setFakeSession(result.cookie);
    return recordFake(store, session.user.id);
  }
  try {
    const supabase = await supabaseForRequest(cfg);
    const { data: factors, error: listError } = await supabase.auth.mfa.listFactors();
    if (listError || !factors) return "unavailable";
    const app = factors.all.find((f) => f.status === "unverified" && f.factor_type === "totp");
    if (!app) return "start_again";
    const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId: app.id, code: given });
    if (error) return codeFailure(error);
    return await recordSupabase(supabase);
  } catch {
    formLog("warn", "admin_two_step_finish_failed", {});
    return "unavailable";
  }
}

/** A refusal that means "another admin confirms it": the switch is on, or an app was recorded before. */
const needsAnotherAdmin = (e: unknown) => isAdminError(e) && e.code === "second_step" && (e.detail === "second_step_required" || e.detail === "second_step_already_recorded");

function recordFake(store: FakeStore, userId: string): "on" | "awaiting" | "unavailable" {
  try {
    fakeConfirmOwnSecondStep(store, userId, true, serverNow());
    return "on";
  } catch (e) {
    return needsAnotherAdmin(e) ? "awaiting" : "unavailable";
  }
}

async function recordSupabase(supabase: Awaited<ReturnType<typeof supabaseForRequest>>): Promise<"on" | "awaiting" | "unavailable"> {
  try {
    await confirmOwnSecondStep(supabase);
    return "on";
  } catch (e) {
    if (needsAnotherAdmin(e)) return "awaiting";
    formLog("warn", "admin_two_step_record_failed", { code: isAdminError(e) ? e.code : null });
    return "unavailable";
  }
}

/**
 * Records the signed-in admin's own app when that was left undone: the app
 * is set up, this session passed its code, nothing is recorded and the
 * switch is off. The setup page calls it when it finds exactly that.
 */
export async function recordOwnSecondStep(): Promise<"on" | "awaiting" | "unavailable"> {
  const cfg = config();
  if (!cfg) return "unavailable";
  if (cfg.kind === "fake") {
    const store = fakeStore();
    const session = fakeSession(cfg.signingKey, (await cookies()).get(FAKE_SESSION_COOKIE)?.value);
    if (!store || !session || !passedSecondStep(session)) return "unavailable";
    return recordFake(store, session.user.id);
  }
  try {
    return await recordSupabase(await supabaseForRequest(cfg));
  } catch {
    return "unavailable";
  }
}
