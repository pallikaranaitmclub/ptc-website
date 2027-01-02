import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FakeStore } from "@/lib/forms/backend/fake";
import { FAKE_ADMIN, FAKE_MEMBER } from "./fake-users";

/**
 * The real sign-in module (auth.ts) with Supabase Auth, cookies and the forms
 * runtime replaced by stand-ins, so each test sees exactly which Auth calls are
 * made. Covers: the Turnstile token on sign-in and reset (fix 1), the shared
 * session cookie options (fix 2), recovery-only password changes (fix 3) and
 * readContext / getAdminContextForAction (fix 5).
 */

type Reply = { data: unknown; error: unknown };
type FakeClient = {
  auth: {
    getClaims: ReturnType<typeof vi.fn>;
    signInWithPassword: ReturnType<typeof vi.fn>;
    resetPasswordForEmail: ReturnType<typeof vi.fn>;
    updateUser: ReturnType<typeof vi.fn>;
    signOut: ReturnType<typeof vi.fn>;
    verifyOtp: ReturnType<typeof vi.fn>;
    exchangeCodeForSession: ReturnType<typeof vi.fn>;
    mfa: { listFactors: ReturnType<typeof vi.fn> };
  };
  rpc: ReturnType<typeof vi.fn>;
};

const sb = vi.hoisted(() => ({ client: null as unknown, options: [] as Record<string, unknown>[] }));
vi.mock("@supabase/ssr", () => ({
  createServerClient: (_url: string, _key: string, options: Record<string, unknown>) => {
    sb.options.push(options);
    return sb.client;
  },
}));

const jar = vi.hoisted(() => new Map<string, { value: string; options?: unknown }>());
vi.mock("next/headers", () => ({
  cookies: async () => ({
    getAll: () => [...jar].map(([name, c]) => ({ name, value: c.value })),
    get: (name: string) => (jar.has(name) ? { name, value: jar.get(name)!.value } : undefined),
    set: (name: string, value: string, options?: unknown) => jar.set(name, { value, options }),
    delete: (name: string) => jar.delete(name),
  }),
}));
vi.mock("next/server", () => ({ connection: async () => {} }));

const rt = vi.hoisted(() => ({ current: null as unknown }));
vi.mock("@/lib/forms/runtime", () => ({ getFormsRuntime: () => rt.current }));

import { confirmRecovery, getAdminContextForAction, recoverySessionState, requestPasswordReset, signIn, updatePassword } from "./auth";
import { FAKE_SESSION_COOKIE, fakeRecoveryToken, fakeSessionValue } from "./fake-auth";
import { RECOVERY_COOKIE, recoveryCookieValid, recoveryCookieValue } from "./recovery";

const RECOVERY_KEY = "ptc-admin-recovery:test-gate-secret-not-real";
const FAKE_KEY = "ptc-fake-admin-session:test-gate-secret-not-real";

/** The signed cookie /admin/auth/confirm sets after a real reset link (review fix 2). */
function withResetCookie(userId: string = FAKE_ADMIN.id) {
  jar.set(RECOVERY_COOKIE, { value: recoveryCookieValue(RECOVERY_KEY, userId, Date.now()) });
}

function client(
  over: Partial<{ claims: Reply; isAdmin: Reply; signIn: Reply; reset: Reply; update: Reply; verifyOtp: Reply; exchange: Reply }> = {},
): FakeClient {
  const c: FakeClient = {
    auth: {
      getClaims: vi.fn(async () => over.claims ?? { data: null, error: null }),
      signInWithPassword: vi.fn(async () => over.signIn ?? { data: {}, error: null }),
      resetPasswordForEmail: vi.fn(async () => over.reset ?? { data: {}, error: null }),
      updateUser: vi.fn(async () => over.update ?? { data: {}, error: null }),
      signOut: vi.fn(async () => ({ error: null })),
      verifyOtp: vi.fn(async () => over.verifyOtp ?? { data: { user: { id: FAKE_ADMIN.id } }, error: null }),
      exchangeCodeForSession: vi.fn(async () => over.exchange ?? { data: { user: { id: FAKE_ADMIN.id } }, error: null }),
      // a login with no authenticator app
      mfa: { listFactors: vi.fn(async () => ({ data: { all: [], totp: [] }, error: null })) },
    },
    // an admin row with no authenticator app and the two-step switch off, so is_admin() decides as before
    rpc: vi.fn(async (name: string) =>
      name === "admin_second_step_state"
        ? { data: [{ listed: true, required: false, has_verified_factor: false, confirmed: false, aal2: false, recorded: false }], error: null }
        : (over.isAdmin ?? { data: false, error: null }),
    ),
  };
  sb.client = c;
  return c;
}

const nowSec = () => Math.floor(Date.now() / 1000);
const claimsWith = (amr: unknown, sub = FAKE_ADMIN.id): Reply => ({
  data: { claims: { sub, email: "admin.test@example.com", amr } },
  error: null,
});

function useSupabase() {
  vi.stubEnv("PTC_BACKEND", "");
  vi.stubEnv("PTC_ADMIN_AUTH", "");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://example.supabase.co");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "test-anon-key-not-real");
  vi.stubEnv("FORMS_GATE_SECRET", "test-gate-secret-not-real");
}

function useFake(verify: (token: string, ip: string | null, action: string) => Promise<boolean>) {
  vi.stubEnv("PTC_BACKEND", "fake");
  vi.stubEnv("PTC_ADMIN_AUTH", "fake");
  vi.stubEnv("FORMS_GATE_SECRET", "test-gate-secret-not-real");
  const store = new FakeStore(null, { admin_users: [{ user_id: FAKE_ADMIN.id, added_by: null, created_at: "2026-12-01T00:00:00.000Z" }] });
  const verifyTurnstile = vi.fn(verify);
  rt.current = { ok: true, config: { backend: "fake" }, backend: { fakeStore: store }, verifyTurnstile };
  return { store, verifyTurnstile };
}

beforeEach(() => {
  jar.clear();
  sb.options.length = 0;
  vi.stubEnv("PTC_TEST_NOW", "");
});
afterEach(() => {
  vi.unstubAllEnvs();
});

describe("fix 1: Turnstile on sign-in and password reset", () => {
  it("sign-in without a token is refused before any Auth call", async () => {
    useSupabase();
    const c = client();
    expect(await signIn("admin.test@example.com", "pw", "")).toBe("captcha");
    expect(c.auth.signInWithPassword).not.toHaveBeenCalled();
  });

  it("sign-in sends the token to Supabase Auth as captchaToken", async () => {
    useSupabase();
    const c = client();
    expect(await signIn("admin.test@example.com", "pw", "token-from-widget")).toBe("ok");
    expect(c.auth.signInWithPassword).toHaveBeenCalledWith({
      email: "admin.test@example.com",
      password: "pw",
      options: { captchaToken: "token-from-widget" },
    });
  });

  it("a token Supabase Auth rejects is a captcha failure, not a wrong password", async () => {
    useSupabase();
    client({ signIn: { data: {}, error: { status: 400, code: "captcha_failed", message: "captcha protection: request disallowed" } } });
    expect(await signIn("admin.test@example.com", "pw", "bad-token")).toBe("captcha");
  });

  it("reset without a token is refused before any Auth call", async () => {
    useSupabase();
    const c = client();
    expect(await requestPasswordReset("admin.test@example.com", "https://site.example/admin/auth/confirm", "")).toBe("captcha");
    expect(c.auth.resetPasswordForEmail).not.toHaveBeenCalled();
  });

  it("reset sends the token to Supabase Auth as captchaToken", async () => {
    useSupabase();
    const c = client();
    expect(await requestPasswordReset("admin.test@example.com", "https://site.example/admin/auth/confirm", "token-from-widget")).toBe("sent");
    expect(c.auth.resetPasswordForEmail).toHaveBeenCalledWith("admin.test@example.com", {
      redirectTo: "https://site.example/admin/auth/confirm",
      captchaToken: "token-from-widget",
    });
  });

  it("the fake sign-in checks the token with the Turnstile verifier, action admin_login", async () => {
    const { verifyTurnstile } = useFake(async () => true);
    expect(await signIn(FAKE_ADMIN.email, FAKE_ADMIN.password, "XXXX.DUMMY.TOKEN.XXXX")).toBe("ok");
    expect(verifyTurnstile).toHaveBeenCalledWith("XXXX.DUMMY.TOKEN.XXXX", null, "admin_login");
    expect(jar.has(FAKE_SESSION_COOKIE)).toBe(true);
  });

  it("the fake sign-in refuses a missing or failing token", async () => {
    const { verifyTurnstile } = useFake(async () => false);
    expect(await signIn(FAKE_ADMIN.email, FAKE_ADMIN.password, "")).toBe("captcha");
    expect(verifyTurnstile).not.toHaveBeenCalled();
    expect(await signIn(FAKE_ADMIN.email, FAKE_ADMIN.password, "failing-token")).toBe("captcha");
    expect(jar.has(FAKE_SESSION_COOKIE)).toBe(false);
  });

  it("the fake reset checks the token with action admin_reset and sends nothing without it", async () => {
    const { store, verifyTurnstile } = useFake(async () => true);
    expect(await requestPasswordReset(FAKE_ADMIN.email, "/admin/auth/confirm", "")).toBe("captcha");
    expect(store.state.outbox).toHaveLength(0);
    expect(await requestPasswordReset(FAKE_ADMIN.email, "/admin/auth/confirm", "XXXX.DUMMY.TOKEN.XXXX")).toBe("sent");
    expect(verifyTurnstile).toHaveBeenCalledWith("XXXX.DUMMY.TOKEN.XXXX", null, "admin_reset");
    expect(store.state.outbox).toHaveLength(1);
  });
});

describe("fix 2: one set of session cookie options for every Supabase client", () => {
  it("passes httpOnly, sameSite lax and path / (not Secure outside production)", async () => {
    useSupabase();
    client();
    await signIn("admin.test@example.com", "pw", "token");
    await getAdminContextForAction();
    expect(sb.options.length).toBeGreaterThanOrEqual(2);
    for (const o of sb.options) expect(o.cookieOptions).toEqual({ httpOnly: true, secure: false, sameSite: "lax", path: "/" });
  });

  it("marks the cookies Secure in production", async () => {
    useSupabase();
    vi.stubEnv("NODE_ENV", "production");
    client();
    await getAdminContextForAction();
    expect(sb.options.at(-1)?.cookieOptions).toEqual({ httpOnly: true, secure: true, sameSite: "lax", path: "/" });
  });
});

describe("fix 3: a new password needs a recent recovery session", () => {
  it("a recovery sign-in from a minute ago may set a new password", async () => {
    useSupabase();
    const c = client({ claims: claimsWith([{ method: "recovery", timestamp: nowSec() - 60 }]) });
    withResetCookie();
    expect(await recoverySessionState()).toBe("ok");
    expect(await updatePassword("a-new-password-1")).toBe("ok");
    expect(c.auth.updateUser).toHaveBeenCalledWith({ password: "a-new-password-1" });
    // the reset cookie is used up
    expect(recoveryCookieValid(RECOVERY_KEY, jar.get(RECOVERY_COOKIE)?.value, FAKE_ADMIN.id, Date.now())).toBe(false);
  });

  it("an otp sign-in from a minute ago also counts (verifyOtp recovery links)", async () => {
    useSupabase();
    client({ claims: claimsWith([{ method: "otp", timestamp: nowSec() - 60 }]) });
    withResetCookie();
    expect(await updatePassword("a-new-password-1")).toBe("ok");
  });

  it("a recovery sign-in older than 15 minutes is refused without calling updateUser", async () => {
    useSupabase();
    const c = client({ claims: claimsWith([{ method: "recovery", timestamp: nowSec() - 16 * 60 }]) });
    withResetCookie();
    expect(await recoverySessionState()).toBe("expired");
    expect(await updatePassword("a-new-password-1")).toBe("expired");
    expect(c.auth.updateUser).not.toHaveBeenCalled();
  });

  it("a normal password session is refused without calling updateUser", async () => {
    useSupabase();
    const c = client({ claims: claimsWith([{ method: "password", timestamp: nowSec() - 30 }]) });
    expect(await recoverySessionState()).toBe("expired");
    expect(await updatePassword("a-new-password-1")).toBe("expired");
    expect(c.auth.updateUser).not.toHaveBeenCalled();
  });

  it("no amr at all, or no session, is refused", async () => {
    useSupabase();
    let c = client({ claims: claimsWith(undefined) });
    expect(await updatePassword("a-new-password-1")).toBe("expired");
    expect(c.auth.updateUser).not.toHaveBeenCalled();
    c = client({ claims: { data: null, error: null } });
    expect(await recoverySessionState()).toBe("signed_out");
    expect(await updatePassword("a-new-password-1")).toBe("signed_out");
    expect(c.auth.updateUser).not.toHaveBeenCalled();
  });

  it("the fake models amr: a reset link session may change the password, a password session may not", async () => {
    useFake(async () => true);
    await signIn(FAKE_ADMIN.email, FAKE_ADMIN.password, "token");
    expect(await recoverySessionState()).toBe("expired");
    expect(await updatePassword("a-new-password-1")).toBe("expired");
    expect(await confirmRecovery({ tokenHash: fakeRecoveryToken(FAKE_KEY, FAKE_ADMIN.id), type: "recovery", code: null })).toBe(true);
    expect(await recoverySessionState()).toBe("ok");
    expect(await updatePassword("a-new-password-1")).toBe("ok");
  });

  it("the fake refuses a reset session older than 15 minutes", async () => {
    useFake(async () => true);
    vi.stubEnv("PTC_TEST_NOW", "2026-12-02T05:00:00Z");
    await confirmRecovery({ tokenHash: fakeRecoveryToken(`ptc-fake-admin-session:test-gate-secret-not-real`, FAKE_ADMIN.id), type: "recovery", code: null });
    vi.stubEnv("PTC_TEST_NOW", "2026-12-02T05:16:00Z");
    expect(await updatePassword("a-new-password-1")).toBe("expired");
  });
});

describe("fix 5: readContext through getAdminContextForAction (the real one)", () => {
  it("a getClaims error means signed out, and is_admin is never asked", async () => {
    useSupabase();
    const c = client({ claims: { data: null, error: { message: "invalid JWT" } } });
    expect(await getAdminContextForAction()).toEqual({ state: "signed_out" });
    expect(c.rpc).not.toHaveBeenCalled();
  });

  it("no claims (no session) means signed out", async () => {
    useSupabase();
    client({ claims: { data: null, error: null } });
    expect(await getAdminContextForAction()).toEqual({ state: "signed_out" });
    client({ claims: { data: { claims: { email: "x@example.com" } }, error: null } });
    expect(await getAdminContextForAction()).toEqual({ state: "signed_out" });
  });

  it("an is_admin rpc error means unavailable, with no data object", async () => {
    useSupabase();
    const c = client({ claims: claimsWith([{ method: "password", timestamp: nowSec() - 60 }]), isAdmin: { data: null, error: { code: "XX000", message: "boom" } } });
    const ctx = await getAdminContextForAction();
    expect(ctx).toEqual({ state: "unavailable" });
    expect("data" in ctx).toBe(false);
    expect(c.rpc).toHaveBeenCalledWith("is_admin");
  });

  it("is_admin false means not an admin, with no data object", async () => {
    useSupabase();
    client({ claims: claimsWith([{ method: "password", timestamp: nowSec() - 60 }], FAKE_MEMBER.id), isAdmin: { data: false, error: null } });
    const ctx = await getAdminContextForAction();
    expect(ctx).toEqual({ state: "not_admin", user: { id: FAKE_MEMBER.id, email: "admin.test@example.com" } });
  });

  it("is_admin true means admin, with the data layer for that user", async () => {
    useSupabase();
    client({ claims: claimsWith([{ method: "password", timestamp: nowSec() - 60 }]), isAdmin: { data: true, error: null } });
    const ctx = await getAdminContextForAction();
    expect(ctx.state).toBe("admin");
    expect(ctx.state === "admin" && ctx.user).toEqual({ id: FAKE_ADMIN.id, email: "admin.test@example.com" });
    expect(ctx.state === "admin" && typeof ctx.data.listAdmins).toBe("function");
  });

  it("is_admin answering anything but true is not admin", async () => {
    useSupabase();
    client({ claims: claimsWith([{ method: "password", timestamp: nowSec() - 60 }]), isAdmin: { data: "true", error: null } });
    expect((await getAdminContextForAction()).state).toBe("not_admin");
  });
});

describe("review fix 1: only a password sign-in opens the admin pages", () => {
  const PASSWORD = [{ method: "password", timestamp: nowSec() - 60 }];
  const MEMBER_CODE = [{ method: "otp", timestamp: nowSec() - 60 }];

  it("an admin signed in with a member email code (amr otp) is not let in, and is_admin is never asked", async () => {
    useSupabase();
    const c = client({ claims: claimsWith(MEMBER_CODE), isAdmin: { data: true, error: null } });
    const ctx = await getAdminContextForAction();
    expect(ctx).toEqual({ state: "needs_password", user: { id: FAKE_ADMIN.id, email: "admin.test@example.com" } });
    expect("data" in ctx).toBe(false);
    expect(c.rpc).not.toHaveBeenCalled();
  });

  it("a reset-link session (amr recovery) is not let in either, and no amr at all is not", async () => {
    useSupabase();
    client({ claims: claimsWith([{ method: "recovery", timestamp: nowSec() - 60 }]), isAdmin: { data: true, error: null } });
    expect((await getAdminContextForAction()).state).toBe("needs_password");
    client({ claims: claimsWith(undefined), isAdmin: { data: true, error: null } });
    expect((await getAdminContextForAction()).state).toBe("needs_password");
  });

  it("the same admin signed in with the password is an admin", async () => {
    useSupabase();
    client({ claims: claimsWith(PASSWORD), isAdmin: { data: true, error: null } });
    expect((await getAdminContextForAction()).state).toBe("admin");
  });

  it("the fake: an otp session of an admin is needs_password, a password session is admin", async () => {
    useFake(async () => true);
    jar.set(FAKE_SESSION_COOKIE, { value: fakeSessionValue(FAKE_KEY, FAKE_ADMIN.id, "otp", new Date()) });
    expect((await getAdminContextForAction()).state).toBe("needs_password");
    jar.set(FAKE_SESSION_COOKIE, { value: fakeSessionValue(FAKE_KEY, FAKE_ADMIN.id, "recovery", new Date()) });
    expect((await getAdminContextForAction()).state).toBe("needs_password");
    jar.set(FAKE_SESSION_COOKIE, { value: fakeSessionValue(FAKE_KEY, FAKE_ADMIN.id, "password", new Date()) });
    expect((await getAdminContextForAction()).state).toBe("admin");
  });
});

describe("review fix 2: /admin/reset needs the signed cookie from a real reset link", () => {
  it("a member email-code sign-in (amr otp, no reset cookie) may not set a password", async () => {
    useSupabase();
    const c = client({ claims: claimsWith([{ method: "otp", timestamp: nowSec() - 60 }], FAKE_MEMBER.id) });
    expect(await recoverySessionState()).toBe("expired");
    expect(await updatePassword("a-new-password-1")).toBe("expired");
    expect(c.auth.updateUser).not.toHaveBeenCalled();
  });

  it("a reset cookie made for another user does not count", async () => {
    useSupabase();
    const c = client({ claims: claimsWith([{ method: "otp", timestamp: nowSec() - 60 }], FAKE_MEMBER.id) });
    withResetCookie(FAKE_ADMIN.id);
    expect(await updatePassword("a-new-password-1")).toBe("expired");
    expect(c.auth.updateUser).not.toHaveBeenCalled();
  });

  it("a real reset link (token_hash) sets the cookie for that user, HttpOnly, SameSite Lax, 15 minutes; then the reset page works", async () => {
    useSupabase();
    const c = client({ claims: claimsWith([{ method: "otp", timestamp: nowSec() - 5 }]) });
    expect(await confirmRecovery({ tokenHash: "hash-from-email", type: "recovery", code: null })).toBe(true);
    expect(c.auth.verifyOtp).toHaveBeenCalledWith({ type: "recovery", token_hash: "hash-from-email" });
    const set = jar.get(RECOVERY_COOKIE);
    expect(recoveryCookieValid(RECOVERY_KEY, set?.value, FAKE_ADMIN.id, Date.now())).toBe(true);
    expect(set?.options).toMatchObject({ httpOnly: true, sameSite: "lax", secure: false, maxAge: 900, path: "/admin" });
    expect(await recoverySessionState()).toBe("ok");
  });

  it("the PKCE code link sets it too; Secure in production", async () => {
    useSupabase();
    vi.stubEnv("NODE_ENV", "production");
    client();
    expect(await confirmRecovery({ tokenHash: null, type: null, code: "pkce-code" })).toBe(true);
    expect(jar.get(RECOVERY_COOKIE)?.options).toMatchObject({ secure: true, httpOnly: true });
  });

  it("a refused link sets no cookie", async () => {
    useSupabase();
    client({ verifyOtp: { data: { user: null }, error: { code: "otp_expired", status: 403 } } });
    expect(await confirmRecovery({ tokenHash: "old", type: "recovery", code: null })).toBe(false);
    expect(jar.has(RECOVERY_COOKIE)).toBe(false);
  });

  it("without FORMS_GATE_SECRET nobody may set a password (unavailable)", async () => {
    useSupabase();
    vi.stubEnv("FORMS_GATE_SECRET", "");
    client({ claims: claimsWith([{ method: "recovery", timestamp: nowSec() - 60 }]) });
    withResetCookie();
    expect(await recoverySessionState()).toBe("unavailable");
  });

  it("the fake: a member code session may not set a password; a fake reset link may", async () => {
    useFake(async () => true);
    jar.set(FAKE_SESSION_COOKIE, { value: fakeSessionValue(FAKE_KEY, FAKE_ADMIN.id, "otp", new Date()) });
    expect(await recoverySessionState()).toBe("expired");
    expect(await updatePassword("a-new-password-1")).toBe("expired");
    expect(await confirmRecovery({ tokenHash: fakeRecoveryToken(FAKE_KEY, FAKE_ADMIN.id), type: "recovery", code: null })).toBe(true);
    expect(await recoverySessionState()).toBe("ok");
  });
});
