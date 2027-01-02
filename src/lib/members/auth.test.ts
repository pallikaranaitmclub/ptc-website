import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FakeStore } from "@/lib/forms/backend/fake";
import { FAKE_MEMBER, FAKE_PASSWORD_MEMBER, FAKE_PROFILE_MEMBER } from "@/lib/admin/fake-users";

/**
 * Member sign-in with an emailed 6 digit code (A1 to A3), with Supabase Auth,
 * cookies and the forms runtime replaced by stand-ins. Error codes are the
 * ones Supabase Auth documents (node_modules/@supabase/auth-js
 * dist/main/lib/error-codes.d.ts; https://supabase.com/docs/guides/auth/debugging/error-codes):
 * signInWithOtp with shouldCreateUser false answers 422 otp_disabled
 * ("Signups not allowed for otp") for an email with no login.
 */

type Reply = { data: unknown; error: unknown };

const sb = vi.hoisted(() => ({ client: null as unknown }));
vi.mock("@supabase/ssr", () => ({ createServerClient: () => sb.client }));

const jar = vi.hoisted(() => new Map<string, { value: string; options?: Record<string, unknown> }>());
vi.mock("next/headers", () => ({
  cookies: async () => ({
    getAll: () => [...jar].map(([name, c]) => ({ name, value: c.value })),
    get: (name: string) => (jar.has(name) ? { name, value: jar.get(name)!.value } : undefined),
    set: (name: string, value: string, options?: Record<string, unknown>) => jar.set(name, { value, options }),
    delete: (name: string) => jar.delete(name),
  }),
}));
vi.mock("next/server", () => ({ connection: async () => {} }));

const rt = vi.hoisted(() => ({ current: null as unknown }));
vi.mock("@/lib/forms/runtime", () => ({ getFormsRuntime: () => rt.current }));

import { FAKE_SESSION_COOKIE } from "@/lib/admin/fake-auth";
import { getMemberContextForAction, memberPasswordStep, PASSWORD_GRANT_COOKIE, requestMemberCode, setMemberPassword, signInMember, verifyMemberCode } from "./auth";

function client(over: Partial<{ otp: Reply; verify: Reply; claims: Reply; profile: Reply; password: Reply; update: Reply; factors: Reply }> = {}) {
  const c = {
    auth: {
      signInWithOtp: vi.fn(async () => over.otp ?? { data: {}, error: null }),
      verifyOtp: vi.fn(async () => over.verify ?? { data: { session: {} }, error: null }),
      signInWithPassword: vi.fn(async () => over.password ?? { data: { session: {} }, error: null }),
      updateUser: vi.fn(async () => over.update ?? { data: { user: {} }, error: null }),
      getClaims: vi.fn(async () => over.claims ?? { data: null, error: null }),
      // a login with no authenticator app
      mfa: { listFactors: vi.fn(async () => over.factors ?? { data: { all: [], totp: [] }, error: null }) },
    },
    rpc: vi.fn(async () => over.profile ?? { data: [], error: null }),
  };
  sb.client = c;
  return c;
}

function useSupabase() {
  vi.stubEnv("PTC_BACKEND", "");
  vi.stubEnv("PTC_ADMIN_AUTH", "");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://example.supabase.co");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "test-anon-key-not-real");
}

const PERSON_ID = "5e000000-0000-4000-8000-00000000000a";

function useFake(verify: (token: string, ip: string | null, action: string) => Promise<boolean> = async () => true) {
  vi.stubEnv("PTC_BACKEND", "fake");
  vi.stubEnv("PTC_ADMIN_AUTH", "fake");
  vi.stubEnv("FORMS_GATE_SECRET", "test-gate-secret-not-real");
  const store = new FakeStore(null, {
    people: [
      {
        id: PERSON_ID,
        full_name: "Nila Membertest",
        bio: null,
        photo_path: null,
        phone: null,
        email: null,
        consent_profile: false,
        consent_photo: false,
        consent_phone: false,
        consent_email: false,
        kind: "member",
        auth_user_id: FAKE_PROFILE_MEMBER.id,
      },
    ],
  });
  const verifyTurnstile = vi.fn(verify);
  rt.current = { ok: true, config: { backend: "fake" }, backend: { fakeStore: store }, verifyTurnstile };
  return { store, verifyTurnstile };
}

const codeIn = (text: string) => /\b(\d{6})\b/.exec(text)?.[1] ?? "";

beforeEach(() => {
  jar.clear();
  vi.stubEnv("PTC_TEST_NOW", "");
});
afterEach(() => {
  vi.unstubAllEnvs();
});

describe("A1 the email step needs a Turnstile token and never creates a login", () => {
  it("without a token: refused before any Auth call", async () => {
    useSupabase();
    const c = client();
    expect(await requestMemberCode("nila.membertest@example.com", "")).toBe("captcha");
    expect(c.auth.signInWithOtp).not.toHaveBeenCalled();
  });

  it("asks Supabase Auth for a code with shouldCreateUser false and the token as captchaToken", async () => {
    useSupabase();
    const c = client();
    expect(await requestMemberCode("nila.membertest@example.com", "token-from-widget")).toBe("sent");
    expect(c.auth.signInWithOtp).toHaveBeenCalledWith({
      email: "nila.membertest@example.com",
      options: { shouldCreateUser: false, captchaToken: "token-from-widget" },
    });
  });

  it.each([
    [{ status: 400, code: "captcha_failed", message: "captcha protection: request disallowed (timeout-or-duplicate)" }, "captcha"],
    [{ status: 429, code: "over_email_send_rate_limit", message: "email rate limit exceeded" }, "too_many"],
    [{ status: 429, code: "over_request_rate_limit", message: "Request rate limit reached" }, "too_many"],
    [{ status: 500, code: "unexpected_failure", message: "Error sending magic link email" }, "unavailable"],
  ])("Auth error %o -> %s", async (error, result) => {
    useSupabase();
    client({ otp: { data: {}, error } });
    expect(await requestMemberCode("nila.membertest@example.com", "token")).toBe(result);
  });

  it("a network failure is unavailable, never 'sent'", async () => {
    useSupabase();
    const c = client();
    c.auth.signInWithOtp.mockRejectedValueOnce(new TypeError("fetch failed"));
    expect(await requestMemberCode("nila.membertest@example.com", "token")).toBe("unavailable");
  });

  it("the fake checks the token with action member_login and sends nothing without a good one", async () => {
    const { store, verifyTurnstile } = useFake(async () => false);
    expect(await requestMemberCode(FAKE_PROFILE_MEMBER.email, "")).toBe("captcha");
    expect(verifyTurnstile).not.toHaveBeenCalled();
    expect(await requestMemberCode(FAKE_PROFILE_MEMBER.email, "failing-token")).toBe("captcha");
    expect(verifyTurnstile).toHaveBeenCalledWith("failing-token", null, "member_login");
    expect(store.state.outbox).toHaveLength(0);
  });
});

describe("A2 an email with no login", () => {
  it.each([
    [{ status: 422, code: "otp_disabled", message: "Signups not allowed for otp" }],
    [{ status: 422, code: "signup_disabled", message: "Signups not allowed for this instance" }],
    [{ status: 400, code: "user_not_found", message: "User not found" }],
  ])("Auth error %o -> unknown_email", async (error) => {
    useSupabase();
    client({ otp: { data: {}, error } });
    expect(await requestMemberCode("nobody@example.com", "token")).toBe("unknown_email");
  });

  it("the fake says unknown_email and sends no email", async () => {
    const { store } = useFake();
    expect(await requestMemberCode("nobody.test@example.com", "XXXX.DUMMY.TOKEN.XXXX")).toBe("unknown_email");
    expect(store.state.outbox).toHaveLength(0);
  });
});

describe("A3 the code signs the member in", () => {
  it("checks the code with verifyOtp type email", async () => {
    useSupabase();
    const c = client();
    expect(await verifyMemberCode("nila.membertest@example.com", "123456")).toBe("ok");
    expect(c.auth.verifyOtp).toHaveBeenCalledWith({ email: "nila.membertest@example.com", token: "123456", type: "email" });
  });

  it.each([
    [{ status: 403, code: "otp_expired", message: "Token has expired or is invalid" }, "invalid"],
    [{ status: 400, code: "validation_failed", message: "Invalid token" }, "invalid"],
    [{ status: 429, code: "over_request_rate_limit", message: "Request rate limit reached" }, "too_many"],
    [{ status: 500, code: "unexpected_failure", message: "boom" }, "unavailable"],
  ])("verifyOtp error %o -> %s", async (error, result) => {
    useSupabase();
    client({ verify: { data: { session: null }, error } });
    expect(await verifyMemberCode("nila.membertest@example.com", "123456")).toBe(result);
  });

  it("the fake emails a 6 digit code; a wrong one is refused, the right one signs in once with an HttpOnly cookie", async () => {
    const { store, verifyTurnstile } = useFake();
    expect(await requestMemberCode(` ${FAKE_PROFILE_MEMBER.email.toUpperCase()} `, "XXXX.DUMMY.TOKEN.XXXX")).toBe("sent");
    expect(verifyTurnstile).toHaveBeenCalledWith("XXXX.DUMMY.TOKEN.XXXX", null, "member_login");
    const mail = store.state.outbox.at(-1)!;
    expect(mail.to).toBe(FAKE_PROFILE_MEMBER.email);
    const code = codeIn(mail.text);
    expect(code).toMatch(/^\d{6}$/);

    const wrong = code === "000000" ? "111111" : "000000";
    expect(await verifyMemberCode(FAKE_PROFILE_MEMBER.email, wrong)).toBe("invalid");
    expect(jar.has(FAKE_SESSION_COOKIE)).toBe(false);

    expect(await verifyMemberCode(FAKE_PROFILE_MEMBER.email, code)).toBe("ok");
    expect(jar.get(FAKE_SESSION_COOKIE)?.options).toMatchObject({ httpOnly: true, sameSite: "lax", path: "/" });

    jar.clear();
    expect(await verifyMemberCode(FAKE_PROFILE_MEMBER.email, code)).toBe("invalid");
  });

  it("the fake code is for that email only", async () => {
    const { store } = useFake();
    await requestMemberCode(FAKE_PROFILE_MEMBER.email, "XXXX.DUMMY.TOKEN.XXXX");
    const code = codeIn(store.state.outbox.at(-1)!.text);
    expect(await verifyMemberCode(FAKE_MEMBER.email, code)).toBe("invalid");
  });
});

describe("who is signed in on the member pages", () => {
  it("Supabase: no session is signed out", async () => {
    useSupabase();
    client();
    expect((await getMemberContextForAction()).state).toBe("signed_out");
  });

  it("Supabase: a login with no linked person is not_linked; a linked one gets its profile", async () => {
    useSupabase();
    const claims = { data: { claims: { sub: FAKE_PROFILE_MEMBER.id, email: FAKE_PROFILE_MEMBER.email } }, error: null };
    let c = client({ claims, profile: { data: [], error: null } });
    expect((await getMemberContextForAction()).state).toBe("not_linked");
    expect(c.rpc).toHaveBeenCalledWith("member_my_profile");

    const row = { id: PERSON_ID, full_name: "Nila Membertest", bio: null, phone: null, email: null, consent_profile: false, consent_photo: false, consent_phone: false, consent_email: false, has_photo: false };
    c = client({ claims, profile: { data: [row], error: null } });
    const ctx = await getMemberContextForAction();
    expect(ctx.state).toBe("member");
    if (ctx.state === "member") expect(ctx.profile.fullName).toBe("Nila Membertest");
  });

  it("Supabase: a failing read is unavailable, not signed out", async () => {
    useSupabase();
    client({ claims: { data: { claims: { sub: FAKE_PROFILE_MEMBER.id } }, error: null }, profile: { data: null, error: { code: "XX000", message: "boom" } } });
    expect((await getMemberContextForAction()).state).toBe("unavailable");
  });

  it("the fake: after the code the linked member sees their profile; an unlinked login is not_linked", async () => {
    const { store } = useFake();
    await requestMemberCode(FAKE_PROFILE_MEMBER.email, "XXXX.DUMMY.TOKEN.XXXX");
    await verifyMemberCode(FAKE_PROFILE_MEMBER.email, codeIn(store.state.outbox.at(-1)!.text));
    const ctx = await getMemberContextForAction();
    expect(ctx.state).toBe("member");
    if (ctx.state === "member") expect(ctx.profile.id).toBe(PERSON_ID);

    jar.clear();
    await requestMemberCode(FAKE_MEMBER.email, "XXXX.DUMMY.TOKEN.XXXX");
    await verifyMemberCode(FAKE_MEMBER.email, codeIn(store.state.outbox.at(-1)!.text));
    expect((await getMemberContextForAction()).state).toBe("not_linked");
  });
});

describe("signing in with email and password", () => {
  it("without a Turnstile token: refused before any Auth call", async () => {
    useSupabase();
    const c = client();
    expect(await signInMember("nila.membertest@example.com", "a-long-password", "")).toBe("captcha");
    expect(c.auth.signInWithPassword).not.toHaveBeenCalled();
  });

  it("passes the email, password and token to Supabase Auth; wrong ones are invalid", async () => {
    useSupabase();
    let c = client();
    expect(await signInMember("nila.membertest@example.com", "a-long-password", "tok")).toBe("ok");
    expect(c.auth.signInWithPassword).toHaveBeenCalledWith({ email: "nila.membertest@example.com", password: "a-long-password", options: { captchaToken: "tok" } });
    c = client({ password: { data: {}, error: { status: 400, code: "invalid_credentials", message: "Invalid login credentials" } } });
    expect(await signInMember("nila.membertest@example.com", "wrong", "tok")).toBe("invalid");
  });

  it("the fake checks the token with action member_login", async () => {
    const { verifyTurnstile } = useFake();
    expect(await signInMember(FAKE_PROFILE_MEMBER.email, FAKE_PROFILE_MEMBER.password, "tok")).toBe("ok");
    expect(verifyTurnstile).toHaveBeenCalledWith("tok", null, "member_login");
    expect((await getMemberContextForAction()).state).toBe("member");
  });
});

describe("setting a password needs an email code from the last 15 minutes", () => {
  const signInByCode = async (store: FakeStore, email: string) => {
    await requestMemberCode(email, "tok");
    expect(await verifyMemberCode(email, codeIn(store.state.outbox.at(-1)!.text))).toBe("ok");
  };

  it("signed out: a code is needed and nothing is saved", async () => {
    useFake();
    expect(await memberPasswordStep()).toEqual({ step: "code", email: null });
    expect(await setMemberPassword("a-brand-new-password")).toBe("expired");
  });

  it("a session signed in with the password cannot change it without a code", async () => {
    useFake();
    await signInMember(FAKE_PROFILE_MEMBER.email, FAKE_PROFILE_MEMBER.password, "tok");
    expect(await memberPasswordStep()).toEqual({ step: "code", email: FAKE_PROFILE_MEMBER.email });
    expect(await setMemberPassword("a-brand-new-password")).toBe("expired");
  });

  it("after the code: the new password works, the old one does not, and the grant is used up", async () => {
    const { store } = useFake();
    await signInByCode(store, FAKE_PASSWORD_MEMBER.email);
    expect(jar.get(PASSWORD_GRANT_COOKIE)?.options).toMatchObject({ httpOnly: true, sameSite: "lax", path: "/members", maxAge: 900 });
    expect(await memberPasswordStep()).toEqual({ step: "password", email: FAKE_PASSWORD_MEMBER.email });
    expect(await setMemberPassword("a-brand-new-password")).toBe("ok");
    expect(jar.get(PASSWORD_GRANT_COOKIE)?.value).toBe("");
    expect(await setMemberPassword("another-new-password")).toBe("expired");
    jar.clear();
    expect(await signInMember(FAKE_PASSWORD_MEMBER.email, FAKE_PASSWORD_MEMBER.password, "tok")).toBe("invalid");
    expect(await signInMember(FAKE_PASSWORD_MEMBER.email, "a-brand-new-password", "tok")).toBe("ok");
  });

  it("another member's grant, or an old one, is refused", async () => {
    const { store } = useFake();
    await signInByCode(store, FAKE_MEMBER.email);
    const others = jar.get(PASSWORD_GRANT_COOKIE)!;
    jar.clear();
    await signInByCode(store, FAKE_PROFILE_MEMBER.email);
    const own = jar.get(PASSWORD_GRANT_COOKIE)!;
    jar.set(PASSWORD_GRANT_COOKIE, others);
    expect(await setMemberPassword("a-brand-new-password")).toBe("expired");
    jar.set(PASSWORD_GRANT_COOKIE, own);
    vi.useFakeTimers({ now: Date.now() + 16 * 60 * 1000 });
    try {
      expect(await setMemberPassword("a-brand-new-password")).toBe("expired");
    } finally {
      vi.useRealTimers();
    }
  });

  describe("Supabase", () => {
    const fresh = (method: string) => ({
      data: { claims: { sub: FAKE_PROFILE_MEMBER.id, email: FAKE_PROFILE_MEMBER.email, amr: [{ method, timestamp: Math.floor(Date.now() / 1000) }] } },
      error: null,
    });
    const verify = { data: { session: {}, user: { id: FAKE_PROFILE_MEMBER.id } }, error: null };

    it("saves with updateUser after a code; a password session is refused even with the cookie", async () => {
      useSupabase();
      vi.stubEnv("FORMS_GATE_SECRET", "test-gate-secret-not-real");
      let c = client({ verify, claims: fresh("otp") });
      await verifyMemberCode(FAKE_PROFILE_MEMBER.email, "123456");
      const grant = jar.get(PASSWORD_GRANT_COOKIE)!;
      expect(await setMemberPassword("a-brand-new-password")).toBe("ok");
      expect(c.auth.updateUser).toHaveBeenCalledWith({ password: "a-brand-new-password" });
      jar.set(PASSWORD_GRANT_COOKIE, grant);
      c = client({ claims: fresh("password") });
      expect(await setMemberPassword("a-brand-new-password")).toBe("expired");
      expect(c.auth.updateUser).not.toHaveBeenCalled();
    });

    it.each([
      ["same_password", "same"],
      ["weak_password", "weak"],
      ["unexpected_failure", "unavailable"],
    ])("updateUser error %s -> %s, and the member can try again", async (code, result) => {
      useSupabase();
      vi.stubEnv("FORMS_GATE_SECRET", "test-gate-secret-not-real");
      client({ verify, claims: fresh("otp"), update: { data: null, error: { status: 422, code } } });
      await verifyMemberCode(FAKE_PROFILE_MEMBER.email, "123456");
      expect(await setMemberPassword("a-brand-new-password")).toBe(result);
      expect((await memberPasswordStep()).step).toBe("password");
    });

    describe("a login with an authenticator app", () => {
      const app = { id: "factor-1", status: "verified", factor_type: "totp" };
      const factors = { data: { all: [app], totp: [app] }, error: null };
      const withCode = {
        data: {
          claims: {
            sub: FAKE_PROFILE_MEMBER.id,
            email: FAKE_PROFILE_MEMBER.email,
            aal: "aal2",
            amr: [
              { method: "otp", timestamp: Math.floor(Date.now() / 1000) },
              { method: "totp", timestamp: Math.floor(Date.now() / 1000) },
            ],
          },
        },
        error: null,
      };

      it("is asked for the app code after the email code, and no password is saved before it", async () => {
        useSupabase();
        vi.stubEnv("FORMS_GATE_SECRET", "test-gate-secret-not-real");
        const c = client({ verify, claims: fresh("otp"), factors });
        await verifyMemberCode(FAKE_PROFILE_MEMBER.email, "123456");
        expect(await memberPasswordStep()).toEqual({ step: "app_code", email: FAKE_PROFILE_MEMBER.email });
        expect(await setMemberPassword("a-brand-new-password")).toBe("needs_code");
        expect(c.auth.updateUser).not.toHaveBeenCalled();
      });

      it("after the app code the new password form shows and the password is saved", async () => {
        useSupabase();
        vi.stubEnv("FORMS_GATE_SECRET", "test-gate-secret-not-real");
        client({ verify, claims: fresh("otp"), factors });
        await verifyMemberCode(FAKE_PROFILE_MEMBER.email, "123456");
        const c = client({ claims: withCode, factors });
        expect((await memberPasswordStep()).step).toBe("password");
        expect(await setMemberPassword("a-brand-new-password")).toBe("ok");
        expect(c.auth.updateUser).toHaveBeenCalledWith({ password: "a-brand-new-password" });
      });

      it("Auth answering insufficient_aal reads as 'the app code first'", async () => {
        useSupabase();
        vi.stubEnv("FORMS_GATE_SECRET", "test-gate-secret-not-real");
        client({ verify, claims: fresh("otp"), update: { data: null, error: { status: 401, code: "insufficient_aal" } } });
        await verifyMemberCode(FAKE_PROFILE_MEMBER.email, "123456");
        expect(await setMemberPassword("a-brand-new-password")).toBe("needs_code");
      });

      it("Auth not answering about the login's apps is 'try again', and no password is saved", async () => {
        useSupabase();
        vi.stubEnv("FORMS_GATE_SECRET", "test-gate-secret-not-real");
        const c = client({ verify, claims: fresh("otp"), factors: { data: null, error: { status: 500 } } });
        await verifyMemberCode(FAKE_PROFILE_MEMBER.email, "123456");
        expect(await setMemberPassword("a-brand-new-password")).toBe("unavailable");
        expect(c.auth.updateUser).not.toHaveBeenCalled();
      });
    });
  });
});
