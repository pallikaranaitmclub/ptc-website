/**
 * Is this session a fresh sign-in from a password reset link? Supabase puts
 * how and when the person signed in into the access token's `amr` claim, a
 * list of { method, timestamp } (timestamp in seconds). Opening a reset link
 * signs the person in with method "recovery" (the code link) or "otp" (the
 * token_hash link). A new password is accepted only within 15 minutes of
 * that, so a signed-in session left open (or stolen) cannot change the
 * password. Admins who want a new password use "Forgot password".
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
