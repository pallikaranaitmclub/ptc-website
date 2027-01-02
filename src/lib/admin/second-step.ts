import "server-only";
import { cookies } from "next/headers";
import { formLog } from "@/lib/forms/log";
import type { FakeStore } from "@/lib/forms/backend/fake";
import { getFormsRuntime } from "@/lib/forms/runtime";
import { serverNow } from "@/lib/test-clock";
import type { SupabaseClient } from "@supabase/supabase-js";
import { getAdminAccessForAction, passedSecondStep, supabaseForRequest, type AdminAccess } from "./auth";
import { readAdminAuthConfig, type AdminAuthConfig } from "./auth-config";
import { FAKE_SESSION_COOKIE, fakeEnrollFactor, fakeFactors, fakeOtpauthUri, fakeSession, fakeChallengeFactor, fakeUnenrollFactor, fakeVerifyChallenge, type FakeMfaError } from "./fake-auth";
import { fakeBeginSecondStepTry, fakeConfirmOwnSecondStep, fakeSecondStepPassed } from "./fake-second-step";
import { hasPasswordSignIn } from "./recovery";
import { beginSecondStepTry, confirmOwnSecondStep, secondStepPassed } from "./supabase-data";
import { isAdminError } from "./types";

/**
 * Two-step sign-in for admins: the code from an authenticator app, kept by
 * Supabase Auth (https://supabase.com/docs/guides/auth/auth-mfa/totp; the
 * calls are auth.mfa.enroll, challenge, verify, listFactors and unenroll of
 * the installed @supabase/auth-js). The fake sign-in does the same on the
 * fake store (fake-auth.ts). Nothing here logs a key, a code or what the QR
 * picture holds, and the key leaves the server only in the answer to the
 * admin who is setting up their own login.
 *
 * Every code check goes through two database functions, called with the
 * server-only gate secret the public forms use (FORMS_GATE_SECRET; never
 * sent to the browser, never logged): admin_second_step_begin_try before
 * Auth is asked (a login has 5 checks in 15 minutes), and
 * admin_second_step_passed after Auth accepted the code, which for the admin
 * sign-in and for setting up also records the session as one the website
 * checked. Without the secret nothing is checked.
 */

/** The name an admin sees for the entry in their authenticator app. */
export const SECOND_STEP_ISSUER = "PTC website admin";

/** The gate secret of the code-step functions, or null when this deploy has none. */
function gateSecret(): string | null {
  return process.env.FORMS_GATE_SECRET?.trim() || null;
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

type AuthErr = { code?: string; status?: number };

export type CodeResult = "ok" | "wrong" | "try_again" | "too_many" | "signed_out" | "unavailable";
type CodeFailure = Exclude<CodeResult, "ok" | "signed_out">;

/**
 * What Supabase Auth answers to a code (error codes:
 * node_modules/@supabase/auth-js/dist/main/lib/error-codes.d.ts). A wrong
 * code is mfa_verification_failed. A challenge that ran out and a request
 * from another network address than the challenge get the plain try-again
 * message; a try the Auth hook turned down reads as too many tries.
 */
function codeFailure(error: AuthErr): Exclude<CodeResult, "ok" | "signed_out"> {
  if (error.code === "mfa_verification_failed") return "wrong";
  if (error.code === "mfa_challenge_expired" || error.code === "mfa_ip_address_mismatch") return "try_again";
  if (error.status === 429 || error.code === "over_request_rate_limit" || error.code === "mfa_verification_rejected") return "too_many";
  return "unavailable";
}

const fakeFailure = (error: FakeMfaError): Exclude<CodeResult, "ok" | "signed_out"> => (error === "mfa_verification_failed" ? "wrong" : "unavailable");

const cleanCode = (code: string) => code.replace(/\s+/g, "");

async function setFakeSession(value: string): Promise<void> {
  (await cookies()).set(FAKE_SESSION_COOKIE, value, { httpOnly: true, sameSite: "lax", path: "/", secure: false });
}

/** After Auth accepted a code on the fake: the website's code check is recorded as passed, the counted try taken back and, when asked, the new session recorded as checked. */
function fakePassed(store: FakeStore, key: string, cookie: string, markSession: boolean, challengeId: string): boolean {
  const fresh = fakeSession(key, cookie);
  if (!fresh) return false;
  try {
    fakeSecondStepPassed(store, true, { userId: fresh.user.id, passed: passedSecondStep(fresh), sessionId: fresh.sessionId }, markSession, challengeId, serverNow());
    return true;
  } catch {
    return false;
  }
}

/**
 * The same on the database, with the session's new token. A refusal
 * (not_allowed) is an answer. Anything else (no answer, a server error) is
 * sent once more with the same challenge id. False: it could not be done,
 * and the session is not treated as checked.
 */
async function supabasePassed(supabase: SupabaseClient, gate: string, markSession: boolean, challengeId: string): Promise<boolean> {
  for (const lastSend of [false, true]) {
    try {
      await secondStepPassed(supabase, gate, markSession, challengeId);
      return true;
    } catch (e) {
      const code = isAdminError(e) ? e.code : null;
      formLog("warn", "admin_code_pass_failed", { code, again: !lastSend && code !== "not_allowed" });
      if (code === "not_allowed") return false;
    }
  }
  return false;
}

/**
 * One code check for one app, the same on all four code steps: the website
 * starts its own challenge, Auth checks the code for it, and the moment
 * Auth accepts, the database is told which challenge passed
 * (admin_second_step_passed) before anything else is done. "ok" only when
 * both said yes.
 */
async function checkCodeWithSupabase(supabase: SupabaseClient, gate: string, factorId: string, code: string, markSession: boolean): Promise<"ok" | CodeFailure> {
  const { data: challenge, error: challengeError } = await supabase.auth.mfa.challenge({ factorId });
  if (challengeError) return codeFailure(challengeError);
  if (!challenge?.id) return "unavailable";
  const { error } = await supabase.auth.mfa.verify({ factorId, challengeId: challenge.id, code });
  if (error) return codeFailure(error);
  return (await supabasePassed(supabase, gate, markSession, challenge.id)) ? "ok" : "unavailable";
}

/** The same on the fake sign-in. The new session cookie is set after the database was told. */
async function checkCodeWithFake(store: FakeStore, key: string, session: NonNullable<ReturnType<typeof fakeSession>>, factorId: string, code: string, markSession: boolean): Promise<"ok" | CodeFailure> {
  const challenge = fakeChallengeFactor(store, session, factorId, serverNow());
  if ("error" in challenge) return fakeFailure(challenge.error);
  const result = fakeVerifyChallenge(store, key, session, factorId, challenge.id, code, serverNow());
  if ("error" in result) return fakeFailure(result.error);
  const told = fakePassed(store, key, result.cookie, markSession, challenge.id);
  await setFakeSession(result.cookie);
  return told ? "ok" : "unavailable";
}

/**
 * The code step: checks the 6 digit code against the login's authenticator
 * app. The try is counted first; when the database says to wait (5 checks
 * in 15 minutes) the answer is "too_many" and Auth is not asked. A right
 * code makes this session one that passed the code (the session cookies are
 * replaced).
 *
 * markSession: true for the admin sign-in, where the session is then
 * recorded as checked by the website (only a session signed in with the
 * password is); false before a new password, where it never is.
 */
export async function verifySecondStepCode(code: string, { markSession }: { markSession: boolean }): Promise<CodeResult> {
  const cfg = config();
  const gate = gateSecret();
  if (!cfg || !gate) return "unavailable";
  const given = cleanCode(code);
  if (cfg.kind === "fake") {
    const store = fakeStore();
    if (!store) return "unavailable";
    const session = fakeSession(cfg.signingKey, (await cookies()).get(FAKE_SESSION_COOKIE)?.value);
    if (!session) return "signed_out";
    if (!fakeBeginSecondStepTry(store, true, session.user.id, serverNow())) return "too_many";
    const app = fakeFactors(store.state, session.user.id).find((f) => f.status === "verified");
    if (!app) return "unavailable";
    return checkCodeWithFake(store, cfg.signingKey, session, app.id, given, markSession && hasPasswordSignIn(session));
  }
  try {
    const supabase = await supabaseForRequest(cfg);
    const { data: claims, error: claimsError } = await supabase.auth.getClaims();
    if (claimsError || typeof claims?.claims?.sub !== "string") return "signed_out";
    const mark = markSession && hasPasswordSignIn(claims.claims as { amr?: unknown });
    if (!(await beginSecondStepTry(supabase, gate))) return "too_many";
    const { data: factors, error: listError } = await supabase.auth.mfa.listFactors();
    if (listError || !factors) return listError?.status === 401 || listError?.status === 403 ? "signed_out" : "unavailable";
    const app = factors.totp[0];
    if (!app) return "unavailable";
    return await checkCodeWithSupabase(supabase, gate, app.id, given, mark);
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
  /** replaced: an unfinished app from an earlier start was removed, so this key is a new one. */
  | { ok: true; key: string; uri: string; replaced: boolean }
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
    const unfinished = fakeFactors(store.state, session.user.id).filter((f) => f.status === "unverified");
    for (const f of unfinished) fakeUnenrollFactor(store, session, f.id);
    const made = fakeEnrollFactor(store, session, serverNow());
    if ("error" in made) return { ok: false, reason: "unavailable" };
    return { ok: true, key: made.factor.secret, uri: fakeOtpauthUri(session.user.email, made.factor.secret, SECOND_STEP_ISSUER), replaced: unfinished.length > 0 };
  }
  try {
    const supabase = await supabaseForRequest(cfg);
    const { data: factors, error: listError } = await supabase.auth.mfa.listFactors();
    if (listError || !factors) return { ok: false, reason: "unavailable" };
    const unfinished = factors.all.filter((f) => f.status === "unverified");
    for (const f of unfinished) {
      const { error } = await supabase.auth.mfa.unenroll({ factorId: f.id });
      if (error) return { ok: false, reason: "unavailable" };
    }
    const { data, error } = await supabase.auth.mfa.enroll({ factorType: "totp", issuer: SECOND_STEP_ISSUER });
    if (error || !data || data.type !== "totp" || !data.totp?.secret || !data.totp?.uri) return { ok: false, reason: "unavailable" };
    return { ok: true, key: data.totp.secret, uri: data.totp.uri, replaced: unfinished.length > 0 };
  } catch {
    formLog("warn", "admin_two_step_start_failed", {});
    return { ok: false, reason: "unavailable" };
  }
}

/** on: two-step sign-in is on for this login. awaiting: set up, another admin confirms it. start_again: no app is waiting for a code. */
export type SetupFinish = "on" | "awaiting" | "wrong" | "try_again" | "too_many" | "start_again" | "not_allowed" | "signed_out" | "unavailable";

/**
 * Finishes setting up: checks the first code from the new app, counted like
 * every code check. A right code sets the app up; this session has then
 * passed the code and is recorded as checked by the website. The admin's own
 * app is recorded at once when that is allowed (recordOwnSecondStep);
 * otherwise another admin confirms it on the Team page.
 */
export async function finishSecondStepSetup(code: string): Promise<SetupFinish> {
  const cfg = config();
  const gate = gateSecret();
  if (!cfg || !gate) return "unavailable";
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
    if (!fakeBeginSecondStepTry(store, true, session.user.id, serverNow())) return "too_many";
    const checked = await checkCodeWithFake(store, cfg.signingKey, session, app.id, given, true);
    if (checked !== "ok") return checked;
    return recordFake(store, session.user.id);
  }
  try {
    const supabase = await supabaseForRequest(cfg);
    const { data: factors, error: listError } = await supabase.auth.mfa.listFactors();
    if (listError || !factors) return "unavailable";
    const app = factors.all.find((f) => f.status === "unverified" && f.factor_type === "totp");
    if (!app) return "start_again";
    if (!(await beginSecondStepTry(supabase, gate))) return "too_many";
    const checked = await checkCodeWithSupabase(supabase, gate, app.id, given, true);
    if (checked !== "ok") return checked;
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
