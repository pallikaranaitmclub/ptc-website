import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { isAdminPublicPath, readAdminAuthConfig, sessionCookieOptions } from "@/lib/admin/auth-config";
import { FAKE_SESSION_COOKIE, fakeSessionUser } from "@/lib/admin/fake-auth";
import { meetings as seedMeetings } from "@/content/seed";
import { meetingGate, numberCheck, parseMeetingNumber } from "@/lib/content/meeting-gate";
import { publicReader } from "@/lib/forms/reader";
import { TABLE_TOPICS } from "@/content/table-topics";
import { topicNumberFrom } from "@/lib/table-topics/practice";
import { BEFORE_CHARTER_PATH } from "@/lib/content/album-paths";

/** Published meeting numbers, as /meetings lists them (the seed's while the database has none). */
const isPublishedMeeting = meetingGate(async () => {
  const reader = publicReader();
  const rows = reader ? await reader.publicMeetings() : [];
  return rows.length > 0 ? rows.map((r) => r.number) : seedMeetings.map((m) => m.number);
});

/**
 * Whether a published meeting is booked on the website and has not ended, so it has an agenda
 * page (public_meeting_agenda). The page comes down at ends_at, or at starts_at when there is no
 * end (Suresh, 17 Dec 2026). Kept for a minute like the other checks.
 */
const hasSiteAgenda = numberCheck(async (number) => {
  const reader = publicReader();
  if (!reader) throw new Error("no reader");
  const agenda = await reader.publicMeetingAgenda(number);
  if (agenda === null) return false;
  const over = Date.parse(agenda.ends_at ?? agenda.starts_at);
  return !(Number.isFinite(over) && over <= Date.now());
});

/**
 * /meetings/<n>, /meetings/<n>/agenda and /gallery/<n>: an unknown or draft number gets the
 * site's 404 page with a real 404 status (see src/lib/content/meeting-gate.ts). The agenda page
 * of a meeting booked in T360 is not found too. Rewriting to a path with no route renders
 * app/not-found.tsx with status 404. Anything else goes on.
 */
async function meetingProxy(request: NextRequest): Promise<NextResponse> {
  // Never decoded: a meeting number is plain digits, so anything else (including
  // "%" or encoded digits) is not found, with no error and no database call.
  if (request.nextUrl.pathname === BEFORE_CHARTER_PATH) return NextResponse.next();
  const segment = request.nextUrl.pathname.split("/")[2] ?? "";
  const number = parseMeetingNumber(segment);
  const published = number === null ? false : await isPublishedMeeting(number);
  if (published === false) return NextResponse.rewrite(new URL("/_not-found-meeting", request.url));
  if (number !== null && request.nextUrl.pathname.endsWith("/agenda") && (await hasSiteAgenda(number)) === false) {
    return NextResponse.rewrite(new URL("/_not-found-meeting", request.url));
  }
  return NextResponse.next();
}

/** /table-topics/<n>: only topics 1 to 50 exist; anything else gets the 404 page with a real 404 status. */
function tableTopicProxy(request: NextRequest): NextResponse {
  const segment = request.nextUrl.pathname.split("/")[2] ?? "";
  if (topicNumberFrom(segment, TABLE_TOPICS.length) === null) return NextResponse.rewrite(new URL("/_not-found-meeting", request.url));
  return NextResponse.next();
}

/** Member pages anyone may open while signed out. Everything else under /members needs a session. */
const MEMBER_PUBLIC_PATHS = ["/members/login", "/members/password"];

/** Where a signed-out visitor to this path goes, or null when the path is open to them. */
function loginPathFor(pathname: string): string | null {
  if (pathname === "/members" || pathname.startsWith("/members/")) {
    return MEMBER_PUBLIC_PATHS.some((p) => pathname === p || pathname.startsWith(`${p}/`)) ? null : "/members/login";
  }
  return isAdminPublicPath(pathname) ? null : "/admin/login";
}

/**
 * Runs before every /admin and /members request (Next.js 16 calls this file proxy.ts:
 * node_modules/next/dist/docs/01-app/01-getting-started/16-proxy.md).
 * 1. Refreshes the Supabase session cookie (auth.getClaims(), as in
 *    https://supabase.com/docs/guides/auth/server-side/nextjs).
 * 2. Sends a signed-out visitor to /admin/login, or /members/login for the member pages.
 * 3. Marks every admin and member response noindex and never cached.
 * This is only the first check: every admin page and Server Action checks
 * the session and is_admin() again on the server, and every member page and
 * Server Action reads the member's own row again on the server.
 */
export async function proxy(request: NextRequest) {
  if (request.nextUrl.pathname.startsWith("/meetings/") || request.nextUrl.pathname.startsWith("/gallery/")) return meetingProxy(request);
  if (request.nextUrl.pathname.startsWith("/table-topics/")) return tableTopicProxy(request);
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

  const loginPath = signedIn ? null : loginPathFor(request.nextUrl.pathname);
  if (loginPath) {
    const login = request.nextUrl.clone();
    login.pathname = loginPath;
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
  matcher: ["/admin", "/admin/:path*", "/members", "/members/:path*", "/meetings/:number", "/meetings/:number/agenda", "/gallery/:number", "/table-topics/:topic"],
};
