import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FakeStore } from "@/lib/forms/backend/fake";
import { FAKE_MEMBER, FAKE_PROFILE_MEMBER } from "@/lib/admin/fake-users";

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
import { getMemberContextForAction, requestMemberCode, verifyMemberCode } from "./auth";

function client(over: Partial<{ otp: Reply; verify: Reply; claims: Reply; profile: Reply }> = {}) {
  const c = {
    auth: {
      signInWithOtp: vi.fn(async () => over.otp ?? { data: {}, error: null }),
      verifyOtp: vi.fn(async () => over.verify ?? { data: { session: {} }, error: null }),
      getClaims: vi.fn(async () => over.claims ?? { data: null, error: null }),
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
