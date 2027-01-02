import "server-only";
import { getAdminContextForAction, type SignedInUser } from "./auth";
import { ADMIN_MESSAGES } from "./messages";
import type { AdminData } from "./types";

export type AdminGate = { ok: true; user: SignedInUser; data: AdminData } | { ok: false; message: string };

/**
 * Every admin Server Action starts here. It reads the session and checks
 * is_admin() on the server for this request, whatever the page showed, and
 * refuses with a plain message when the person is signed out or not an admin.
 * That includes an admin whose session has not passed the authenticator app
 * code, and one who still has to set up two-step sign-in or be confirmed.
 */
export async function adminGate(): Promise<AdminGate> {
  const ctx = await getAdminContextForAction();
  switch (ctx.state) {
    case "admin":
      return { ok: true, user: ctx.user, data: ctx.data };
    case "not_admin":
      return { ok: false, message: ADMIN_MESSAGES.notAdmin };
    case "needs_password":
      return { ok: false, message: ADMIN_MESSAGES.needsPassword };
    case "needs_second_step":
      return { ok: false, message: ADMIN_MESSAGES.needsSecondStep };
    case "needs_setup":
      return { ok: false, message: ADMIN_MESSAGES.needsSetup };
    case "awaiting_confirmation":
      return { ok: false, message: ADMIN_MESSAGES.awaitingConfirmation };
    case "signed_out":
      return { ok: false, message: ADMIN_MESSAGES.signedOut };
    case "not_configured":
      return { ok: false, message: ADMIN_MESSAGES.notConfigured };
    default:
      return { ok: false, message: ADMIN_MESSAGES.unavailable };
  }
}
