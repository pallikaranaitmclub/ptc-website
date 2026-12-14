import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Is this session a fresh sign-in from a password reset link? Supabase puts
 * how and when the person signed in into the access token's `amr` claim, a
 * list of { method, timestamp } (timestamp in seconds). Opening a reset link
 * signs the person in with method "recovery" (the code link) or "otp" (the
 * token_hash link). A new password is accepted only within 15 minutes of
 * that, so a signed-in session left open (or stolen) cannot change the
 * password. Admins who want a new password use "Forgot password".
 * A member's email code sign-in also has method "otp", so /admin/reset also
 * needs the reset-link cookie below (recoveryCookieValid).
 * https://supabase.com/docs/guides/auth/jwt-fields
 */

export const RECOVERY_MAX_AGE_SECONDS = 15 * 60;
/** Allowed clock difference between Supabase Auth and this server. */
const CLOCK_SKEW_SECONDS = 60;

export type AmrEntry = { method: string; timestamp: number };

export function isRecentRecovery(claims: { amr?: unknown } | null | undefined, nowMs: number): boolean {
  const amr = claims?.amr;
  if (!Array.isArray(amr)) return false;
  const now = nowMs / 1000;
  return amr.some((entry: unknown) => {
    if (typeof entry !== "object" || entry === null) return false;
    const { method, timestamp } = entry as { method?: unknown; timestamp?: unknown };
    if (method !== "recovery" && method !== "otp") return false;
    if (typeof timestamp !== "number" || !Number.isFinite(timestamp)) return false;
    const age = now - timestamp;
    return age >= -CLOCK_SKEW_SECONDS && age <= RECOVERY_MAX_AGE_SECONDS;
  });
}

/**
 * May this session use the admin pages? Only a sign-in with the admin's
 * password may. A member's email code (amr "otp") signs in the same login
 * with the same cookies, and so does a reset link ("otp" or "recovery"):
 * neither opens /admin.
 */
export function hasPasswordSignIn(claims: { amr?: unknown } | null | undefined): boolean {
  const amr = claims?.amr;
  if (!Array.isArray(amr)) return false;
  return amr.some((entry: unknown) => typeof entry === "object" && entry !== null && (entry as { method?: unknown }).method === "password");
}

/**
 * The reset-link cookie. A member's email code gives the same amr "otp" as a
 * reset link, so the amr check alone cannot tell them apart. /admin/auth/confirm
 * therefore sets this cookie after a reset link worked: the user id, an expiry
 * 15 minutes on, and an HMAC of both with a key made from FORMS_GATE_SECRET
 * (a server-only secret every deploy already has for the public forms).
 * /admin/reset needs it, for the same user, as well as the amr check.
 */
export const RECOVERY_COOKIE = "ptc-admin-recovery";

export function recoveryCookieKey(env: Record<string, string | undefined>): string | null {
  const secret = env.FORMS_GATE_SECRET?.trim();
  return secret ? `ptc-admin-recovery:${secret}` : null;
}

const recoverySig = (key: string, userId: string, exp: string) => createHmac("sha256", key).update(`recovery-cookie:${userId}:${exp}`).digest("hex");

/** `<user id>.<expiry, unix seconds>.<hmac>` */
export function recoveryCookieValue(key: string, userId: string, nowMs: number): string {
  const exp = String(Math.floor(nowMs / 1000) + RECOVERY_MAX_AGE_SECONDS);
  return `${userId}.${exp}.${recoverySig(key, userId, exp)}`;
}

export function recoveryCookieValid(key: string, value: string | undefined, userId: string, nowMs: number): boolean {
  if (!value) return false;
  const parts = value.split(".");
  if (parts.length !== 3) return false;
  const [id, exp, sig] = parts;
  if (id !== userId || !/^\d{1,12}$/.test(exp)) return false;
  const given = Buffer.from(sig);
  const expected = Buffer.from(recoverySig(key, id, exp));
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return false;
  return Number(exp) * 1000 > nowMs;
}
