/**
 * The fake sign-in for tests and local runs (PTC_ADMIN_AUTH=fake, refused in
 * production by auth-config.ts). Sessions are a cookie holding the user id and
 * an HMAC of it, so the proxy can check them without shared memory. Passwords
 * are the fixed ones in fake-users.ts; a reset changes them in memory only.
 */
import { createHmac, randomBytes, randomInt, randomUUID, timingSafeEqual } from "node:crypto";
import type { FakeFactorRow, FakeState, FakeStore } from "@/lib/forms/backend/fake";
import { FAKE_USERS, type FakeUser } from "./fake-users";
import { base32Encode, totpMatches } from "./totp";

export const FAKE_SESSION_COOKIE = "ptc-fake-admin-session";

function sign(key: string, value: string): string {
  return createHmac("sha256", key).update(value).digest("hex");
}

/** How the fake session signed in, like the amr claim of a Supabase token (otp: the member's emailed code). */
export type FakeSignInMethod = "password" | "recovery" | "otp";
/**
 * Like the claims of a Supabase token: amr lists how the session signed in,
 * and "totp" once it passed the authenticator app code; aal is aal2 from then on.
 */
export type FakeSession = {
  user: FakeUser;
  amr: { method: FakeSignInMethod | "totp"; timestamp: number }[];
  aal: "aal1" | "aal2";
  /** Like the session_id claim: a uuid worked out from what the cookie holds, so it needs no shared memory. */
  sessionId: string;
};

/** A uuid-shaped id from the signed text of a session cookie. */
function sessionIdOf(key: string, signedText: string): string {
  const h = sign(key, `session-id:${signedText}`);
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

/**
 * Supabase Auth ends a login's other sessions that have not passed the
 * authenticator app code when one session passes it. The fake keeps a count
 * per login in memory: each pass adds one, a session remembers the count it
 * was made at, and a session without the code made at an older count is over.
 */
const SESSION_EPOCHS = Symbol.for("ptc.fakeAdmin.sessionEpochs");
type EpochHolder = { [SESSION_EPOCHS]?: Map<string, number> };

function sessionEpochs(): Map<string, number> {
  const h = globalThis as EpochHolder;
  h[SESSION_EPOCHS] ??= new Map();
  return h[SESSION_EPOCHS];
}

const seconds = (at: Date) => Math.floor(at.getTime() / 1000);

/**
 * `<user id>.<method>.<unix seconds>.<hmac>`: the proxy can check it without shared memory.
 * Once the login has passed an authenticator app code anywhere, or this session has (`codeAt`), it is
 * `<user id>.<method>.<unix seconds>.<count>.<code unix seconds or 0>.<hmac>`.
 */
export function fakeSessionValue(key: string, userId: string, method: FakeSignInMethod, at: Date, codeAt: Date | null = null): string {
  const ts = seconds(at);
  const epoch = sessionEpochs().get(userId) ?? 0;
  if (epoch === 0 && !codeAt) return `${userId}.${method}.${ts}.${sign(key, `session:${userId}:${method}:${ts}`)}`;
  const code = codeAt ? seconds(codeAt) : 0;
  return `${userId}.${method}.${ts}.${epoch}.${code}.${sign(key, `session:${userId}:${method}:${ts}:${epoch}:${code}`)}`;
}

/** The session a cookie holds, or null when it is missing, forged or ended. */
export function fakeSession(key: string, value: string | undefined): FakeSession | null {
  if (!value) return null;
  const parts = value.split(".");
  if (parts.length !== 4 && parts.length !== 6) return null;
  const [id, method, ts] = parts;
  const [epoch, code] = parts.length === 6 ? [parts[3], parts[4]] : ["0", "0"];
  const sig = parts[parts.length - 1];
  if (method !== "password" && method !== "recovery" && method !== "otp") return null;
  if (![ts, epoch, code].every((n) => /^\d{1,12}$/.test(n))) return null;
  const given = Buffer.from(sig);
  const signedText = parts.length === 6 ? `session:${id}:${method}:${ts}:${epoch}:${code}` : `session:${id}:${method}:${ts}`;
  const expected = Buffer.from(sign(key, signedText));
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
  const user = FAKE_USERS.find((u) => u.id === id);
  if (!user) return null;
  const passed = Number(code) > 0;
  if (!passed && Number(epoch) < (sessionEpochs().get(id) ?? 0)) return null;
  const amr: FakeSession["amr"] = [{ method, timestamp: Number(ts) }];
  if (passed) amr.push({ method: "totp", timestamp: Number(code) });
  return { user, amr, aal: passed ? "aal2" : "aal1", sessionId: sessionIdOf(key, signedText) };
}

/** The user a session cookie belongs to, or null when it is missing or forged. */
export function fakeSessionUser(key: string, value: string | undefined): FakeUser | null {
  return fakeSession(key, value)?.user ?? null;
}

/** A one-time-looking recovery token for the fake reset email. */
export function fakeRecoveryToken(key: string, userId: string): string {
  return `${userId}.${sign(key, `recovery:${userId}`)}`;
}

export function fakeRecoveryUser(key: string, token: string): FakeUser | null {
  const dot = token.lastIndexOf(".");
  if (dot < 1) return null;
  const id = token.slice(0, dot);
  if (token !== fakeRecoveryToken(key, id)) return null;
  return FAKE_USERS.find((u) => u.id === id) ?? null;
}

const PASSWORDS = Symbol.for("ptc.fakeAdmin.passwords");
type Holder = { [PASSWORDS]?: Map<string, string> };

function passwords(): Map<string, string> {
  const h = globalThis as Holder;
  h[PASSWORDS] ??= new Map(FAKE_USERS.map((u) => [u.id, u.password]));
  return h[PASSWORDS];
}

export function fakeCheckPassword(email: string, password: string): FakeUser | null {
  const user = FAKE_USERS.find((u) => u.email === email.trim().toLowerCase());
  // Supabase refuses a login whose email is not confirmed (email_not_confirmed).
  if (!user || !user.emailConfirmed) return null;
  return passwords().get(user.id) === password ? user : null;
}

export function fakeSetPassword(userId: string, password: string): void {
  passwords().set(userId, password);
}

export function fakeUserByEmail(email: string): FakeUser | null {
  return FAKE_USERS.find((u) => u.email === email.trim().toLowerCase()) ?? null;
}

/**
 * The member sign-in code of the fake (6 digits, like Supabase's email OTP):
 * one live code per login, used once, valid for an hour (Supabase's default
 * email OTP expiry). Kept in memory only.
 */
const OTP_CODES = Symbol.for("ptc.fakeAdmin.otpCodes");
type OtpHolder = { [OTP_CODES]?: Map<string, { code: string; expiresAt: number }> };
const FAKE_OTP_SECONDS = 3600;

function otpCodes(): Map<string, { code: string; expiresAt: number }> {
  const h = globalThis as OtpHolder;
  h[OTP_CODES] ??= new Map();
  return h[OTP_CODES];
}

export function fakeIssueOtp(userId: string, now: Date): string {
  const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
  otpCodes().set(userId, { code, expiresAt: now.getTime() + FAKE_OTP_SECONDS * 1000 });
  return code;
}

/** The user the code belongs to, once; null for a wrong, used or expired code. */
export function fakeVerifyOtp(email: string, code: string, now: Date): FakeUser | null {
  const user = fakeUserByEmail(email);
  if (!user) return null;
  const live = otpCodes().get(user.id);
  if (!live || live.expiresAt <= now.getTime()) return null;
  const given = Buffer.from(code);
  const expected = Buffer.from(live.code);
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
  otpCodes().delete(user.id);
  return user;
}

/**
 * Authenticator apps of the fake logins, kept in the fake store like
 * auth.mfa_factors (state.mfa_factors). The fake refuses what Supabase Auth
 * refuses: adding an app, or removing a finished one, from a session that has
 * not passed the code once the login has an app; and a wrong code. Codes are
 * checked for real (totp.ts), so tests work them out from the key.
 */
export type FakeMfaError = "insufficient_aal" | "mfa_factor_not_found" | "mfa_verification_failed";

export function fakeFactors(state: FakeState, userId: string): FakeFactorRow[] {
  return state.mfa_factors.filter((f) => f.user_id === userId);
}

export function fakeHasVerifiedFactor(state: FakeState, userId: string): boolean {
  return state.mfa_factors.some((f) => f.user_id === userId && f.status === "verified");
}

/** A password change needs a session that passed the code once the login has an app (Supabase Auth: insufficient_aal). */
export function fakePasswordChangeAllowed(state: FakeState, session: FakeSession): boolean {
  return session.aal === "aal2" || !fakeHasVerifiedFactor(state, session.user.id);
}

/** What an authenticator app scans: the otpauth address with the key, for this login. */
export function fakeOtpauthUri(email: string, secret: string, issuer: string): string {
  return `otpauth://totp/${encodeURIComponent(issuer)}:${encodeURIComponent(email)}?secret=${secret}&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=6&period=30`;
}

/** Starts a new app for the session's login: not finished until a code from it is accepted. */
export function fakeEnrollFactor(store: FakeStore, session: FakeSession, now: Date, newId: () => string = randomUUID): { factor: FakeFactorRow } | { error: FakeMfaError } {
  if (session.aal !== "aal2" && fakeHasVerifiedFactor(store.state, session.user.id)) return { error: "insufficient_aal" };
  const factor: FakeFactorRow = { id: newId(), user_id: session.user.id, status: "unverified", factor_type: "totp", created_at: now.toISOString(), secret: base32Encode(randomBytes(20)) };
  store.state.mfa_factors.push(factor);
  store.persist();
  return { factor };
}

/** Removes apps, and with each its code checks (auth.mfa_challenges goes with its factor). */
export function forgetFactors(state: FakeState, ids: Set<string>): void {
  state.mfa_factors = state.mfa_factors.filter((f) => !ids.has(f.id));
  state.mfa_challenges = state.mfa_challenges.filter((c) => !ids.has(c.factor_id));
}

export function fakeUnenrollFactor(store: FakeStore, session: FakeSession, factorId: string): FakeMfaError | null {
  const factor = fakeFactors(store.state, session.user.id).find((f) => f.id === factorId);
  if (!factor) return "mfa_factor_not_found";
  if (factor.status === "verified" && session.aal !== "aal2") return "insufficient_aal";
  forgetFactors(store.state, new Set([factor.id]));
  store.persist();
  return null;
}

/** Starts a code check for one of the login's apps (Supabase Auth: mfa.challenge). */
export function fakeChallengeFactor(store: FakeStore, session: FakeSession, factorId: string, now: Date, newId: () => string = randomUUID): { id: string } | { error: FakeMfaError } {
  if (!fakeFactors(store.state, session.user.id).some((f) => f.id === factorId)) return { error: "mfa_factor_not_found" };
  const id = newId();
  store.state.mfa_challenges.push({ id, factor_id: factorId, created_at: now.toISOString(), verified_at: null });
  store.persist();
  return { id };
}

/**
 * Checks a code for a started code check (Supabase Auth: mfa.verify). A
 * wrong code writes nothing. A right code is noted on the code check with
 * its time, finishes the app if it was new (and drops the login's other
 * unfinished apps), ends the login's other sessions that have not passed
 * the code, and gives the value of this session's new cookie, which has
 * passed it.
 */
export function fakeVerifyChallenge(
  store: FakeStore,
  key: string,
  session: FakeSession,
  factorId: string,
  challengeId: string,
  code: string,
  now: Date,
): { cookie: string } | { error: FakeMfaError } {
  const userId = session.user.id;
  const factor = fakeFactors(store.state, userId).find((f) => f.id === factorId);
  const challenge = store.state.mfa_challenges.find((c) => c.id === challengeId && c.factor_id === factorId);
  if (!factor || !challenge) return { error: "mfa_factor_not_found" };
  if (!totpMatches(factor.secret, code, now)) return { error: "mfa_verification_failed" };
  challenge.verified_at = now.toISOString();
  if (factor.status === "unverified") {
    factor.status = "verified";
    const dropped = new Set(store.state.mfa_factors.filter((f) => f !== factor && f.user_id === userId && f.status !== "verified").map((f) => f.id));
    forgetFactors(store.state, dropped);
  }
  store.persist();
  sessionEpochs().set(userId, (sessionEpochs().get(userId) ?? 0) + 1);
  const first = session.amr[0];
  return { cookie: fakeSessionValue(key, userId, first.method as FakeSignInMethod, new Date(first.timestamp * 1000), now) };
}
