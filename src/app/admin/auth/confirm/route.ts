import { NextResponse, type NextRequest } from "next/server";
import { confirmRecovery } from "@/lib/admin/auth";

/**
 * The link in the password reset email. It signs the person in for a short
 * while (verifyOtp with type recovery, or the PKCE code) and sets the signed
 * 15 minute reset cookie (src/lib/admin/recovery.ts), then opens the page to
 * choose a new password. https://supabase.com/docs/guides/auth/passwords
 */
export async function GET(request: NextRequest) {
  const q = request.nextUrl.searchParams;
  await confirmRecovery({ tokenHash: q.get("token_hash"), type: q.get("type"), code: q.get("code") });
  const to = request.nextUrl.clone();
  to.pathname = "/admin/reset";
  to.search = "";
  // The reset page itself says when the link did not work.
  const response = NextResponse.redirect(to);
  response.headers.set("Cache-Control", "private, no-store");
  return response;
}
