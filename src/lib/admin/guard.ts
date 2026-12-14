import "server-only";
import { getAdminContextForAction, type SignedInUser } from "./auth";
import { ADMIN_MESSAGES } from "./messages";
import type { AdminData } from "./types";

export type AdminGate = { ok: true; user: SignedInUser; data: AdminData } | { ok: false; message: string };

/**
 * Every admin Server Action starts here. It reads the session and checks
 * is_admin() on the server for this request, whatever the page showed, and
 * refuses with a plain message when the person is signed out or not an admin.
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
    case "signed_out":
      return { ok: false, message: ADMIN_MESSAGES.signedOut };
    case "not_configured":
      return { ok: false, message: ADMIN_MESSAGES.notConfigured };
    default:
      return { ok: false, message: ADMIN_MESSAGES.unavailable };
  }
}
