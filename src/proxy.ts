import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { isAdminPublicPath, readAdminAuthConfig, sessionCookieOptions } from "@/lib/admin/auth-config";
import { FAKE_SESSION_COOKIE, fakeSessionUser } from "@/lib/admin/fake-auth";

/**
 * Runs before every /admin request (Next.js 16 calls this file proxy.ts:
 * node_modules/next/dist/docs/01-app/01-getting-started/16-proxy.md).
 * 1. Refreshes the Supabase session cookie (auth.getClaims(), as in
 *    https://supabase.com/docs/guides/auth/server-side/nextjs).
 * 2. Sends a signed-out visitor to /admin/login.
 * 3. Marks every admin response noindex and never cached.
 * This is only the first check: every admin page and Server Action checks
 * the session and is_admin() again on the server.
 */
export async function proxy(request: NextRequest) {
  let response = NextResponse.next({ request });
  let signedIn = false;

  let cfg: ReturnType<typeof readAdminAuthConfig> = null;
  try {
    cfg = readAdminAuthConfig(process.env);
  } catch {
    cfg = null;
  }

  if (cfg?.kind === "fake") {
    signedIn = fakeSessionUser(cfg.signingKey, request.cookies.get(FAKE_SESSION_COOKIE)?.value) !== null;
  } else if (cfg?.kind === "supabase") {
    const supabase = createServerClient(cfg.url, cfg.anonKey, {
      // The same options as every other Supabase client here: HttpOnly, SameSite=Lax, Secure in production.
      cookieOptions: sessionCookieOptions(),
      cookies: {
        getAll: () => request.cookies.getAll(),
        setAll(list, headers) {
          for (const { name, value } of list) request.cookies.set(name, value);
          response = NextResponse.next({ request });
          for (const { name, value, options } of list) response.cookies.set(name, value, options);
          for (const [key, value] of Object.entries(headers ?? {})) response.headers.set(key, value);
        },
      },
    });
    try {
      const { data } = await supabase.auth.getClaims();
      signedIn = typeof data?.claims?.sub === "string";
    } catch {
      signedIn = false;
    }
  }

  if (!signedIn && !isAdminPublicPath(request.nextUrl.pathname)) {
    const login = request.nextUrl.clone();
    login.pathname = "/admin/login";
    login.search = "";
    const redirect = NextResponse.redirect(login);
    // keep any refreshed or cleared session cookies
    for (const c of response.cookies.getAll()) redirect.cookies.set(c);
    return noStore(redirect);
  }
  return noStore(response);
}

function noStore(response: NextResponse): NextResponse {
  response.headers.set("Cache-Control", "private, no-cache, no-store, max-age=0, must-revalidate");
  response.headers.set("X-Robots-Tag", "noindex, nofollow");
  return response;
}

export const config = {
  matcher: ["/admin", "/admin/:path*"],
};
