/**
 * The fake sign-in for tests and local runs (PTC_ADMIN_AUTH=fake, refused in
 * production by auth-config.ts). Sessions are a cookie holding the user id and
 * an HMAC of it, so the proxy can check them without shared memory. Passwords
 * are the fixed ones in fake-users.ts; a reset changes them in memory only.
 */
import { createHmac, randomInt, timingSafeEqual } from "node:crypto";
import { FAKE_USERS, type FakeUser } from "./fake-users";

export const FAKE_SESSION_COOKIE = "ptc-fake-admin-session";

function sign(key: string, value: string): string {
  return createHmac("sha256", key).update(value).digest("hex");
}

/** How the fake session signed in, like the amr claim of a Supabase token (otp: the member's emailed code). */
export type FakeSignInMethod = "password" | "recovery" | "otp";
export type FakeSession = { user: FakeUser; amr: { method: FakeSignInMethod; timestamp: number }[] };

/** `<user id>.<method>.<unix seconds>.<hmac>`: the proxy can check it without shared memory. */
export function fakeSessionValue(key: string, userId: string, method: FakeSignInMethod, at: Date): string {
  const ts = Math.floor(at.getTime() / 1000);
  return `${userId}.${method}.${ts}.${sign(key, `session:${userId}:${method}:${ts}`)}`;
}

/** The session a cookie holds, or null when it is missing or forged. */
export function fakeSession(key: string, value: string | undefined): FakeSession | null {
  if (!value) return null;
  const parts = value.split(".");
  if (parts.length !== 4) return null;
  const [id, method, ts, sig] = parts;
  if ((method !== "password" && method !== "recovery" && method !== "otp") || !/^\d{1,12}$/.test(ts)) return null;
  const given = Buffer.from(sig);
  const expected = Buffer.from(sign(key, `session:${id}:${method}:${ts}`));
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
  const user = FAKE_USERS.find((u) => u.id === id);
  return user ? { user, amr: [{ method, timestamp: Number(ts) }] } : null;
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
