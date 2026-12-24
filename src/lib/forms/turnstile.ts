import { isTurnstileTestKey } from "./config";

/**
 * Server-side Turnstile check (Cloudflare siteverify).
 * https://developers.cloudflare.com/turnstile/get-started/server-side-validation/
 * A token is accepted only if siteverify says success, names the same action
 * the form's widget was rendered with, and (when SITE_HOSTNAME is set) was
 * solved on our hostname. So a token from one form cannot be replayed on
 * another, and a token from another site cannot be used here.
 */

export const SITEVERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify";

/**
 * The action each form's widget sends (data-action), checked on the server.
 * admin_login and admin_reset are the admin sign-in and reset forms, and
 * member_login the member sign-in and code request; with the real database Supabase Auth
 * checks their tokens (CAPTCHA protection).
 */
export type TurnstileAction = "visit" | "contact" | "rsvp" | "guestbook" | "admin_login" | "admin_reset" | "member_login" | "room";

export type TurnstileVerifier = (token: string, ip: string | null, action: TurnstileAction) => Promise<boolean>;

type SiteverifyReply = { success?: unknown; action?: unknown; hostname?: unknown };

export function turnstileVerifier(
  secret: string,
  fetchImpl: typeof fetch = fetch,
  options: { hostname?: string | null } = {},
): TurnstileVerifier {
  // Cloudflare's test secrets reply without an action. Test keys are refused
  // with the real database and in production (config.ts), so this only
  // applies locally and in the browser tests.
  const testSecret = isTurnstileTestKey(secret);
  const hostname = options.hostname?.trim().toLowerCase() || null;
  return async (token, ip, action) => {
    if (!token || token.length > 2048) return false;
    const body = new URLSearchParams({ secret, response: token });
    if (ip) body.set("remoteip", ip);
    const res = await fetchImpl(SITEVERIFY_URL, { method: "POST", body, signal: AbortSignal.timeout(8000) });
    if (!res.ok) return false;
    const data = (await res.json()) as SiteverifyReply;
    if (data.success !== true) return false;
    const actionOk = data.action === action || (testSecret && data.action === undefined);
    if (!actionOk) return false;
    if (hostname && (typeof data.hostname !== "string" || data.hostname.toLowerCase() !== hostname)) return false;
    return true;
  };
}
