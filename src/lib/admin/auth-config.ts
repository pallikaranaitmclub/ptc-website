/**
 * How admins sign in, read from the environment (pure, for tests).
 *
 * - Supabase Auth (the normal case): NEXT_PUBLIC_SUPABASE_URL and
 *   NEXT_PUBLIC_SUPABASE_ANON_KEY. Every admin read and write then runs with
 *   the anon key and the admin's own session, so RLS decides.
 * - The fake sign-in (PTC_ADMIN_AUTH=fake): fixed test logins on the fake
 *   backend's in-memory store. Allowed only where the fake backend is allowed
 *   (selectBackendKind throws on a production deploy and in a production build
 *   without the browser-test flag), and only together with PTC_BACKEND=fake.
 */
import { isTurnstileTestKey, selectBackendKind, turnstileTestKeysAllowed, type Env } from "@/lib/forms/config";

export type AdminAuthConfig =
  | { kind: "supabase"; url: string; anonKey: string }
  | { kind: "fake"; signingKey: string };

/** null means the admin area is not set up here (it then says so and nothing works). Throws for a forbidden setup. */
export function readAdminAuthConfig(env: Env): AdminAuthConfig | null {
  const choice = (env.PTC_ADMIN_AUTH ?? "").trim();
  if (choice !== "" && choice !== "supabase" && choice !== "fake") {
    throw new Error(`PTC_ADMIN_AUTH must be empty, "supabase" or "fake", not "${choice}".`);
  }
  if (choice === "fake") {
    if (env.VERCEL_ENV === "production") throw new Error("PTC_ADMIN_AUTH=fake is not allowed on a production deploy (VERCEL_ENV=production).");
    // Throws in production exactly like the fake backend does.
    if (selectBackendKind(env) !== "fake") throw new Error("PTC_ADMIN_AUTH=fake needs PTC_BACKEND=fake.");
    const secret = env.FORMS_GATE_SECRET?.trim();
    if (!secret) throw new Error("PTC_ADMIN_AUTH=fake needs FORMS_GATE_SECRET to sign its test sessions.");
    return { kind: "fake", signingKey: `ptc-fake-admin-session:${secret}` };
  }
  // The real sign-in never runs against the fake store.
  if (selectBackendKind(env) === "fake") return null;
  const url = env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const anonKey = env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim();
  if (!url || !anonKey) return null;
  return { kind: "supabase", url, anonKey };
}

/** Admin pages anyone may open while signed out. Everything else under /admin needs a session. */
export const ADMIN_PUBLIC_PATHS = ["/admin/login", "/admin/forgot", "/admin/reset", "/admin/auth/confirm"] as const;

export function isAdminPublicPath(pathname: string): boolean {
  return ADMIN_PUBLIC_PATHS.some((p) => pathname === p || pathname.startsWith(`${p}/`));
}

/**
 * Options for every Supabase session cookie (passed as cookieOptions to each
 * createServerClient). httpOnly is safe here because only the server reads
 * the session: there is no createBrowserClient in this app, and @supabase/ssr
 * on the server reads and writes cookies only through getAll and setAll
 * (node_modules/@supabase/ssr/docs/design.md; its default is httpOnly false
 * only so a browser client can read document.cookie).
 */
export function sessionCookieOptions(env: Env = process.env) {
  return { httpOnly: true, secure: env.NODE_ENV === "production", sameSite: "lax", path: "/" } as const;
}

/**
 * The Turnstile site key for the admin sign-in and reset forms, or null when
 * there is none or it is a Cloudflare test key where test keys are refused
 * (the same rule as the public forms, src/lib/forms/config.ts). Without it the
 * sign-in page says the admin area is not set up.
 */
export function adminTurnstileSiteKey(env: Env): string | null {
  const key = env.NEXT_PUBLIC_TURNSTILE_SITE_KEY?.trim() ?? "";
  if (!key) return null;
  try {
    if (isTurnstileTestKey(key) && !turnstileTestKeysAllowed(env, selectBackendKind(env))) return null;
  } catch {
    return null;
  }
  return key;
}
