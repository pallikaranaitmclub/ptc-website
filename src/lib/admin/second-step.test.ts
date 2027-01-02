import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FakeStore, type FakeState } from "@/lib/forms/backend/fake";
import { FAKE_ADMIN, FAKE_HELPER, FAKE_MEMBER, FAKE_STEP_ADMIN, FAKE_STEP_ADMIN_KEY } from "./fake-users";

/**
 * Two-step sign-in for admins, through the real sign-in modules (auth.ts,
 * second-step.ts, members/auth.ts) with cookies and the forms runtime
 * replaced by stand-ins. The first half runs on the fake sign-in, whose
 * authenticator codes are checked for real; the second half on a stand-in
 * for Supabase Auth, to see exactly which calls are made and how each answer
 * is read (error codes: node_modules/@supabase/auth-js/dist/main/lib/error-codes.d.ts).
 */

type Reply = { data: unknown; error: unknown };

const sb = vi.hoisted(() => ({ client: null as unknown }));
vi.mock("@supabase/ssr", () => ({ createServerClient: () => sb.client }));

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

const logged = vi.hoisted(() => [] as unknown[][]);
vi.mock("@/lib/forms/log", () => ({ formLog: (...args: unknown[]) => void logged.push(args) }));

import { requestMemberCode, memberPasswordStep, setMemberPassword, verifyMemberCode } from "@/lib/members/auth";
import { confirmRecovery, getAdminAccessForAction, getAdminContextForAction, recoverySessionState, requestPasswordReset, signIn, signOut, updatePassword, type AdminContext } from "./auth";
import { FAKE_SESSION_COOKIE, fakeSetPassword } from "./fake-auth";
import { FakeAdminData } from "./fake-data";
import { adminGate } from "./guard";
import { ADMIN_MESSAGES } from "./messages";
import { finishSecondStepSetup, recordOwnSecondStep, startSecondStepSetup, verifySecondStepCode } from "./second-step";
import { totpCode } from "./totp";

const NOW = new Date("2026-12-02T05:30:00.000Z");
const FACTOR = "fac00000-0000-4000-8000-0000000000aa";
const SEEDED_AT = "2026-12-01T00:00:00.000Z";
const adminRow = (user: { id: string }) => ({ user_id: user.id, added_by: null, created_at: SEEDED_AT });
/** An admin whose authenticator app is set up and recorded. */
const confirmedRows = (user: { id: string }, key: string, factorId = FACTOR): Pick<FakeState, "admin_users" | "mfa_factors"> => ({
  admin_users: [{ ...adminRow(user), second_step_factor_id: factorId, second_step_confirmed_at: SEEDED_AT, second_step_confirmed_by: user.id }],
  mfa_factors: [{ id: factorId, user_id: user.id, status: "verified", factor_type: "totp", created_at: SEEDED_AT, secret: key }],
});

function useFake(seed: Partial<FakeState>) {
  vi.stubEnv("PTC_BACKEND", "fake");
  vi.stubEnv("PTC_ADMIN_AUTH", "fake");
  vi.stubEnv("FORMS_GATE_SECRET", "test-gate-secret-not-real");
  vi.stubEnv("PTC_TEST_NOW", NOW.toISOString());
  const store = new FakeStore(null, seed);
  rt.current = { ok: true, config: { backend: "fake" }, backend: { fakeStore: store }, verifyTurnstile: async () => true };
  return store;
}

/** Every admin state seen in a test, so "never an admin" can be said about the whole path. */
const seen: AdminContext["state"][] = [];
async function state(): Promise<AdminContext["state"]> {
  const ctx = await getAdminContextForAction();
  seen.push(ctx.state);
  // the admin data exists only for an admin
  expect("data" in ctx).toBe(ctx.state === "admin");
  return ctx.state;
}

const codeFor = (key: string) => totpCode(key, NOW);
const wrongCodeFor = (key: string) => (codeFor(key) === "000000" ? "111111" : "000000");
const lastCode = (store: FakeStore) => /\b(\d{6})\b/.exec(store.state.outbox.at(-1)!.text)![1];

beforeEach(() => {
  jar.clear();
  seen.length = 0;
  logged.length = 0;
  // another test file's logins never share this one's ended sessions
  (globalThis as Record<symbol, unknown>)[Symbol.for("ptc.fakeAdmin.sessionEpochs")] = undefined;
  (globalThis as Record<symbol, unknown>)[Symbol.for("ptc.fakeAdmin.passwords")] = undefined;
});
afterEach(() => {
  vi.unstubAllEnvs();
  rt.current = null;
  sb.client = null;
});

describe("an admin with two-step sign-in (the fake sign-in)", () => {
  it("a session signed in by email code, that then sets a password and signs in with it, is not an admin without the app code", async () => {
    const store = useFake(confirmedRows(FAKE_STEP_ADMIN, FAKE_STEP_ADMIN_KEY));
    const { email } = FAKE_STEP_ADMIN;

    // the member email code signs the login in, without the password
    expect(await requestMemberCode(email, "token")).toBe("sent");
    expect(await verifyMemberCode(email, lastCode(store))).toBe("ok");
    expect(await state()).toBe("needs_password");

    // a new password is not saved from that session: the app code comes first
    expect(await memberPasswordStep()).toEqual({ step: "app_code", email });
    expect(await setMemberPassword("a-new-password-123")).toBe("needs_code");
    expect(await signIn(email, "a-new-password-123", "token")).toBe("invalid");

    // with the app code the password may be set; the email-code session still does not open the admin pages
    expect(await verifySecondStepCode(codeFor(FAKE_STEP_ADMIN_KEY))).toBe("ok");
    expect(await memberPasswordStep()).toEqual({ step: "password", email });
    expect(await setMemberPassword("a-new-password-123")).toBe("ok");
    expect(await state()).toBe("needs_password");

    // signing in with that password asks for the app code before anything else
    await signOut();
    expect(await signIn(email, "a-new-password-123", "token")).toBe("ok");
    expect(await state()).toBe("needs_second_step");
    expect(await adminGate()).toEqual({ ok: false, message: ADMIN_MESSAGES.needsSecondStep });
    expect(await verifySecondStepCode(wrongCodeFor(FAKE_STEP_ADMIN_KEY))).toBe("wrong");
    expect(await state()).toBe("needs_second_step");
    expect(seen).not.toContain("admin");

    // the right code opens the admin pages
    expect(await verifySecondStepCode(codeFor(FAKE_STEP_ADMIN_KEY))).toBe("ok");
    expect(await state()).toBe("admin");
    expect((await adminGate()).ok).toBe(true);
  });

  it("a password alone does not open the admin pages once two-step sign-in is set up, however the password was set", async () => {
    useFake(confirmedRows(FAKE_STEP_ADMIN, FAKE_STEP_ADMIN_KEY));
    fakeSetPassword(FAKE_STEP_ADMIN.id, "set-some-other-way-123");
    expect(await signIn(FAKE_STEP_ADMIN.email, "set-some-other-way-123", "token")).toBe("ok");
    expect(await state()).toBe("needs_second_step");
    const gate = await adminGate();
    expect(gate).toEqual({ ok: false, message: ADMIN_MESSAGES.needsSecondStep });
    expect(seen).not.toContain("admin");
  });

  it("with the switch on, an admin without an authenticator app is not an admin; after setting up they wait for another admin", async () => {
    const store = useFake({
      ...confirmedRows(FAKE_STEP_ADMIN, FAKE_STEP_ADMIN_KEY),
      admin_security: { second_step_required: true, required_at: SEEDED_AT, required_by: FAKE_STEP_ADMIN.id },
    });
    store.state.admin_users.push(adminRow(FAKE_ADMIN));

    expect(await signIn(FAKE_ADMIN.email, FAKE_ADMIN.password, "token")).toBe("ok");
    expect(await state()).toBe("needs_setup");
    expect(await adminGate()).toEqual({ ok: false, message: ADMIN_MESSAGES.needsSetup });

    const start = await startSecondStepSetup();
    if (!start.ok) throw new Error(start.reason);
    expect(await state()).toBe("needs_setup");
    expect(await finishSecondStepSetup(wrongCodeFor(start.key))).toBe("wrong");
    expect(await finishSecondStepSetup(codeFor(start.key))).toBe("awaiting");
    expect(await state()).toBe("awaiting_confirmation");
    expect(await adminGate()).toEqual({ ok: false, message: ADMIN_MESSAGES.awaitingConfirmation });
    expect(await recordOwnSecondStep()).toBe("awaiting");
    expect(seen).not.toContain("admin");

    // another admin with two-step sign-in confirms on the Team page
    await new FakeAdminData(store, FAKE_STEP_ADMIN.id, () => NOW, undefined, true).confirmSecondStep(FAKE_ADMIN.id);
    expect(await state()).toBe("admin");
  });

  it("an admin without an authenticator app is an admin as before while the switch is off", async () => {
    useFake({ admin_users: [adminRow(FAKE_ADMIN)] });
    expect(await signIn(FAKE_ADMIN.email, FAKE_ADMIN.password, "token")).toBe("ok");
    expect(await state()).toBe("admin");
    const access = await getAdminAccessForAction();
    expect(access.step).toEqual({ listed: true, required: false, hasVerifiedFactor: false, confirmed: false, aal2: false, recorded: false });
  });

  it("setting up: the key works in an authenticator app, the admin stays signed in, and the change is in the audit log", async () => {
    const store = useFake({ admin_users: [adminRow(FAKE_ADMIN)] });
    expect(await signIn(FAKE_ADMIN.email, FAKE_ADMIN.password, "token")).toBe("ok");
    const otherDevice = jar.get(FAKE_SESSION_COOKIE)!.value;

    const start = await startSecondStepSetup();
    if (!start.ok) throw new Error(start.reason);
    expect(start.uri).toContain(`secret=${start.key}`);
    expect(start.uri.startsWith("otpauth://totp/")).toBe(true);
    // not finished yet: still an admin as before
    expect(await state()).toBe("admin");

    expect(await finishSecondStepSetup(codeFor(start.key))).toBe("on");
    expect(await state()).toBe("admin");
    const row = store.state.admin_users[0];
    expect(row.second_step_factor_id).toBe(store.state.mfa_factors[0].id);
    expect(row.second_step_confirmed_by).toBe(FAKE_ADMIN.id);
    expect(store.state.audit_log.at(-1)).toMatchObject({ actor: FAKE_ADMIN.id, table_name: "admin_users", row_id: FAKE_ADMIN.id, action: "update" });

    // the same login on another device, which has not entered the code, is signed out
    jar.set(FAKE_SESSION_COOKIE, { value: otherDevice });
    expect(await state()).toBe("signed_out");
  });

  it("an unfinished app from an earlier try is removed before a new one is started", async () => {
    const store = useFake({ admin_users: [adminRow(FAKE_ADMIN)] });
    await signIn(FAKE_ADMIN.email, FAKE_ADMIN.password, "token");
    const first = await startSecondStepSetup();
    const second = await startSecondStepSetup();
    if (!first.ok || !second.ok) throw new Error("setup did not start");
    expect(second.key).not.toBe(first.key);
    expect(store.state.mfa_factors).toHaveLength(1);
    expect(store.state.mfa_factors[0]).toMatchObject({ status: "unverified", secret: second.key });
    // the first key no longer finishes anything
    expect(await finishSecondStepSetup(codeFor(first.key))).toBe("wrong");
  });

  it("a code with no setup started says to start again", async () => {
    useFake({ admin_users: [adminRow(FAKE_ADMIN)] });
    await signIn(FAKE_ADMIN.email, FAKE_ADMIN.password, "token");
    expect(await finishSecondStepSetup("123456")).toBe("start_again");
  });

  it("setup is for admins signed in with their password: nothing is set up for anyone else", async () => {
    const store = useFake({ admin_users: [adminRow(FAKE_ADMIN)] });
    // signed out
    expect(await startSecondStepSetup()).toEqual({ ok: false, reason: "signed_out" });
    // a member who is not an admin
    await signIn(FAKE_MEMBER.email, FAKE_MEMBER.password, "token");
    expect(await startSecondStepSetup()).toEqual({ ok: false, reason: "not_allowed" });
    expect(await finishSecondStepSetup("123456")).toBe("not_allowed");
    // an admin signed in with an email code, not the password
    await signOut();
    await requestMemberCode(FAKE_ADMIN.email, "token");
    await verifyMemberCode(FAKE_ADMIN.email, lastCode(store));
    expect(await startSecondStepSetup()).toEqual({ ok: false, reason: "not_allowed" });
    expect(store.state.mfa_factors).toHaveLength(0);
  });

  it("an admin who is already set up cannot start again from the website", async () => {
    const store = useFake(confirmedRows(FAKE_STEP_ADMIN, FAKE_STEP_ADMIN_KEY));
    await signIn(FAKE_STEP_ADMIN.email, FAKE_STEP_ADMIN.password, "token");
    expect(await startSecondStepSetup()).toEqual({ ok: false, reason: "not_allowed" });
    await verifySecondStepCode(codeFor(FAKE_STEP_ADMIN_KEY));
    expect(await state()).toBe("admin");
    expect(await startSecondStepSetup()).toEqual({ ok: false, reason: "not_allowed" });
    expect(store.state.mfa_factors).toHaveLength(1);
  });

  it("after the owner removes an admin's app, that login sets up again and waits for another admin, with the switch off", async () => {
    const store = useFake({
      admin_users: [...confirmedRows(FAKE_STEP_ADMIN, FAKE_STEP_ADMIN_KEY).admin_users, ...confirmedRows(FAKE_HELPER, "ORSXG5BNNBSWY4DFOIWWWZLZ", "fac00000-0000-4000-8000-0000000000bb").admin_users],
      mfa_factors: confirmedRows(FAKE_STEP_ADMIN, FAKE_STEP_ADMIN_KEY).mfa_factors,
    });
    // the helper's app is gone (removed in the Supabase dashboard); the record of it stays
    await signIn(FAKE_HELPER.email, FAKE_HELPER.password, "token");
    expect(await state()).toBe("needs_setup");
    const start = await startSecondStepSetup();
    if (!start.ok) throw new Error(start.reason);
    expect(await finishSecondStepSetup(codeFor(start.key))).toBe("awaiting");
    expect(await state()).toBe("awaiting_confirmation");
    expect(seen).not.toContain("admin");
    await new FakeAdminData(store, FAKE_STEP_ADMIN.id, () => NOW, undefined, true).confirmSecondStep(FAKE_HELPER.id);
    expect(await state()).toBe("admin");
  });

  it("an app that is set up but was never recorded is recorded when the setup page asks again", async () => {
    const store = useFake({
      admin_users: [adminRow(FAKE_ADMIN)],
      mfa_factors: [{ id: FACTOR, user_id: FAKE_ADMIN.id, status: "verified", factor_type: "totp", created_at: SEEDED_AT, secret: FAKE_STEP_ADMIN_KEY }],
    });
    await signIn(FAKE_ADMIN.email, FAKE_ADMIN.password, "token");
    expect(await state()).toBe("needs_second_step");
    // without the code nothing is recorded
    expect(await recordOwnSecondStep()).toBe("unavailable");
    expect(await verifySecondStepCode(codeFor(FAKE_STEP_ADMIN_KEY))).toBe("ok");
    expect(await state()).toBe("needs_setup");
    expect(await recordOwnSecondStep()).toBe("on");
    expect(await state()).toBe("admin");
    expect(store.state.admin_users[0].second_step_factor_id).toBe(FACTOR);
  });

  it("a reset link for a login with an authenticator app asks for its code before a new password is saved", async () => {
    const store = useFake(confirmedRows(FAKE_STEP_ADMIN, FAKE_STEP_ADMIN_KEY));
    expect(await requestPasswordReset(FAKE_STEP_ADMIN.email, "http://localhost/admin/auth/confirm", "token")).toBe("sent");
    const link = new URL(store.state.outbox.at(-1)!.text, "http://localhost");
    expect(await confirmRecovery({ tokenHash: link.searchParams.get("token_hash"), type: "recovery", code: null })).toBe(true);

    expect(await recoverySessionState()).toBe("needs_code");
    expect(await updatePassword("a-new-password-123")).toBe("needs_code");
    await signOut();
    expect(await signIn(FAKE_STEP_ADMIN.email, "a-new-password-123", "token")).toBe("invalid");

    // again, this time with the app code
    await requestPasswordReset(FAKE_STEP_ADMIN.email, "http://localhost/admin/auth/confirm", "token");
    await confirmRecovery({ tokenHash: link.searchParams.get("token_hash"), type: "recovery", code: null });
    expect(await verifySecondStepCode(wrongCodeFor(FAKE_STEP_ADMIN_KEY))).toBe("wrong");
    expect(await recoverySessionState()).toBe("needs_code");
    expect(await verifySecondStepCode(codeFor(FAKE_STEP_ADMIN_KEY))).toBe("ok");
    expect(await recoverySessionState()).toBe("ok");
    expect(await updatePassword("a-new-password-123")).toBe("ok");
    // the reset session never opens the admin pages
    expect(await state()).toBe("needs_password");
  });

  it("a login without an authenticator app sets a new password as before", async () => {
    const store = useFake({ admin_users: [adminRow(FAKE_ADMIN)] });
    await requestMemberCode(FAKE_MEMBER.email, "token");
    await verifyMemberCode(FAKE_MEMBER.email, lastCode(store));
    expect(await memberPasswordStep()).toEqual({ step: "password", email: FAKE_MEMBER.email });
    expect(await setMemberPassword("a-new-password-123")).toBe("ok");
  });

  it("no key and no code is ever logged", async () => {
    useFake({ admin_users: [adminRow(FAKE_ADMIN)] });
    const spies = (["log", "info", "warn", "error"] as const).map((m) => vi.spyOn(console, m).mockImplementation(() => {}));
    await signIn(FAKE_ADMIN.email, FAKE_ADMIN.password, "token");
    const start = await startSecondStepSetup();
    if (!start.ok) throw new Error(start.reason);
    await finishSecondStepSetup(wrongCodeFor(start.key));
    await finishSecondStepSetup(codeFor(start.key));
    const all = JSON.stringify([logged, spies.flatMap((s) => s.mock.calls)]);
    expect(all).not.toContain(start.key);
    expect(all).not.toContain(codeFor(start.key));
    expect(all).not.toContain("otpauth");
    for (const s of spies) s.mockRestore();
  });
});

// Supabase Auth and the database, replaced by a stand-in ------------------------------------------------

type StateRow = { listed: boolean; required: boolean | null; has_verified_factor: boolean | null; confirmed: boolean | null; aal2: boolean | null; recorded: boolean | null };
const row = (over: Partial<StateRow> = {}): StateRow => ({ listed: true, required: false, has_verified_factor: false, confirmed: false, aal2: false, recorded: false, ...over });
const MISSING_FUNCTION = { code: "PGRST202", message: "Could not find the function public.admin_second_step_state without parameters in the schema cache" };
const USER = "ad000000-0000-4000-8000-0000000000f1";
const nowSec = () => Math.floor(Date.now() / 1000);

function client(
  over: Partial<{
    aal: "aal1" | "aal2" | undefined;
    amr: unknown;
    state: Reply;
    isAdmin: Reply;
    factors: { id: string; status: string; factor_type: string }[];
    listFactors: Reply;
    verify: Reply;
    enroll: Reply;
    unenroll: Reply;
    update: Reply;
    confirmOwn: Reply;
    listAdmins: Reply;
  }> = {},
) {
  const factors = over.factors ?? [];
  const claims = { sub: USER, email: "someone@example.com", amr: over.amr ?? [{ method: "password", timestamp: nowSec() }], ...("aal" in over ? (over.aal ? { aal: over.aal } : {}) : { aal: "aal1" }) };
  const c = {
    auth: {
      getClaims: vi.fn(async () => ({ data: { claims }, error: null })),
      updateUser: vi.fn(async () => over.update ?? { data: {}, error: null }),
      mfa: {
        listFactors: vi.fn(async () => over.listFactors ?? { data: { all: factors, totp: factors.filter((f) => f.status === "verified" && f.factor_type === "totp") }, error: null }),
        challengeAndVerify: vi.fn(async () => over.verify ?? { data: {}, error: null }),
        challenge: vi.fn(),
        verify: vi.fn(),
        enroll: vi.fn(async () => over.enroll ?? { data: { id: "new-factor", type: "totp", totp: { secret: "NEWKEYNEWKEYNEWK", uri: "otpauth://totp/x?secret=NEWKEYNEWKEYNEWK", qr_code: "ignored" } }, error: null }),
        unenroll: vi.fn(async () => over.unenroll ?? { data: {}, error: null }),
      },
    },
    rpc: vi.fn(async (name: string) => {
      if (name === "admin_second_step_state") return over.state ?? { data: [row()], error: null };
      if (name === "is_admin") return over.isAdmin ?? { data: true, error: null };
      if (name === "admin_confirm_own_second_step") return over.confirmOwn ?? { data: null, error: null };
      if (name === "admin_list_admins") return over.listAdmins ?? { data: [], error: null };
      return { data: null, error: { code: "PGRST202", message: `no ${name}` } };
    }),
  };
  sb.client = c;
  return c;
}

function useSupabase() {
  vi.stubEnv("PTC_BACKEND", "");
  vi.stubEnv("PTC_ADMIN_AUTH", "");
  vi.stubEnv("PTC_TEST_NOW", "");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://example.supabase.co");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "test-anon-key-not-real");
  vi.stubEnv("FORMS_GATE_SECRET", "test-gate-secret-not-real");
}

const rpcNames = (c: ReturnType<typeof client>) => c.rpc.mock.calls.map((call) => call[0]);

describe("the admin check with Supabase Auth", () => {
  beforeEach(useSupabase);

  const cases: { name: string; state: Partial<StateRow>; isAdmin?: boolean; expected: AdminContext["state"]; asksIsAdmin: boolean }[] = [
    { name: "no app, switch off: an admin as before", state: {}, expected: "admin", asksIsAdmin: true },
    { name: "an app set up, session without the code: the code step", state: { has_verified_factor: true, confirmed: true, recorded: true }, expected: "needs_second_step", asksIsAdmin: false },
    { name: "an app set up but not recorded, session without the code: the code step", state: { has_verified_factor: true }, expected: "needs_second_step", asksIsAdmin: false },
    { name: "an app recorded, session with the code: an admin", state: { has_verified_factor: true, confirmed: true, recorded: true, aal2: true }, expected: "admin", asksIsAdmin: true },
    { name: "switch on, no app: set up first", state: { required: true }, expected: "needs_setup", asksIsAdmin: false },
    { name: "switch on, app set up, not confirmed: waits for another admin", state: { required: true, has_verified_factor: true, aal2: true }, expected: "awaiting_confirmation", asksIsAdmin: false },
    { name: "an app was recorded and is gone: set up again", state: { recorded: true }, expected: "needs_setup", asksIsAdmin: false },
    { name: "an app was recorded, a new one is set up: waits for another admin, switch off", state: { recorded: true, has_verified_factor: true, aal2: true }, expected: "awaiting_confirmation", asksIsAdmin: false },
    { name: "an app set up with the code passed, nothing recorded, switch off: finishes on the setup page", state: { has_verified_factor: true, aal2: true }, expected: "needs_setup", asksIsAdmin: false },
    { name: "not in admin_users: not an admin", state: { listed: false, required: null, has_verified_factor: null, confirmed: null, aal2: null, recorded: null }, expected: "not_admin", asksIsAdmin: false },
    { name: "the database says no in the end: not an admin", state: {}, isAdmin: false, expected: "not_admin", asksIsAdmin: true },
  ];
  for (const c of cases) {
    it(c.name, async () => {
      const sbClient = client({ state: { data: [row(c.state)], error: null }, isAdmin: { data: c.isAdmin ?? true, error: null } });
      const ctx = await getAdminContextForAction();
      expect(ctx.state).toBe(c.expected);
      expect("data" in ctx).toBe(c.expected === "admin");
      expect(rpcNames(sbClient)).toEqual(c.asksIsAdmin ? ["admin_second_step_state", "is_admin"] : ["admin_second_step_state"]);
      const gate = await adminGate();
      expect(gate.ok).toBe(c.expected === "admin");
    });
  }

  it("a session without the password is told to use the password before anything is asked of the database", async () => {
    const sbClient = client({ amr: [{ method: "otp", timestamp: nowSec() }] });
    expect((await getAdminContextForAction()).state).toBe("needs_password");
    expect(sbClient.rpc).not.toHaveBeenCalled();
  });

  it("a database or network failure is 'try again', never an admin", async () => {
    client({ state: { data: null, error: { code: "57014", message: "canceling statement due to statement timeout" } } });
    expect((await getAdminContextForAction()).state).toBe("unavailable");
    client({ state: { data: "not a row", error: null } });
    expect((await getAdminContextForAction()).state).toBe("unavailable");
    client({ isAdmin: { data: null, error: { message: "TypeError: fetch failed" } } });
    expect((await getAdminContextForAction()).state).toBe("unavailable");
    expect((await adminGate()).ok).toBe(false);
  });

  it("an unreadable 'required' keeps the requirement on", async () => {
    client({ state: { data: [row({ required: null })], error: null } });
    expect((await getAdminContextForAction()).state).toBe("needs_setup");
  });

  describe("a database that does not have two-step sign-in yet", () => {
    it("the admin pages work as before: is_admin() alone decides", async () => {
      const sbClient = client({ state: { data: null, error: MISSING_FUNCTION } });
      const access = await getAdminAccessForAction();
      expect(access.ctx.state).toBe("admin");
      expect(access.step).toBeNull();
      expect(rpcNames(sbClient)).toEqual(["admin_second_step_state", "is_admin"]);
      client({ state: { data: null, error: MISSING_FUNCTION }, isAdmin: { data: false, error: null } });
      expect((await getAdminContextForAction()).state).toBe("not_admin");
    });

    it("the Team list still reads, without two-step columns", async () => {
      client({
        state: { data: null, error: MISSING_FUNCTION },
        listAdmins: { data: [{ user_id: USER, email: "someone@example.com", added_at: "2026-12-01T00:00:00+00:00", added_by_email: null }], error: null },
      });
      const ctx = await getAdminContextForAction();
      if (ctx.state !== "admin") throw new Error(ctx.state);
      expect(await ctx.data.listAdmins()).toEqual([
        { userId: USER, email: "someone@example.com", addedByEmail: null, createdAt: "2026-12-01T00:00:00.000Z", secondStep: null, secondStepConfirmedAt: null, secondStepSetUpAt: null },
      ]);
      expect(await ctx.data.secondStepState()).toBeNull();
    });

    it("setup says it is not available yet and asks Auth for nothing", async () => {
      const sbClient = client({ state: { data: null, error: MISSING_FUNCTION } });
      expect(await startSecondStepSetup()).toEqual({ ok: false, reason: "not_available" });
      expect(sbClient.auth.mfa.enroll).not.toHaveBeenCalled();
    });
  });
});

describe("the code step with Supabase Auth", () => {
  beforeEach(useSupabase);
  const app = { id: "factor-1", status: "verified", factor_type: "totp" };

  it("asks for a challenge and checks the code in one call, for the login's app, ignoring spaces", async () => {
    const sbClient = client({ factors: [{ id: "factor-0", status: "unverified", factor_type: "totp" }, app] });
    expect(await verifySecondStepCode(" 123 456 ")).toBe("ok");
    expect(sbClient.auth.mfa.challengeAndVerify).toHaveBeenCalledExactlyOnceWith({ factorId: "factor-1", code: "123456" });
    expect(sbClient.auth.mfa.challenge).not.toHaveBeenCalled();
    expect(sbClient.auth.mfa.verify).not.toHaveBeenCalled();
  });

  const answers: [string, { code?: string; status?: number }, string][] = [
    ["a wrong code", { code: "mfa_verification_failed", status: 422 }, "wrong"],
    ["a challenge that ran out", { code: "mfa_challenge_expired", status: 422 }, "try_again"],
    ["a request from another network address", { code: "mfa_ip_address_mismatch", status: 422 }, "try_again"],
    ["a try the Auth hook turned down", { code: "mfa_verification_rejected", status: 403 }, "try_again"],
    ["too many tries", { code: "over_request_rate_limit", status: 429 }, "too_many"],
    ["anything else", { code: "unexpected_failure", status: 500 }, "unavailable"],
  ];
  for (const [name, error, expected] of answers) {
    it(`${name} reads as "${expected}"`, async () => {
      client({ factors: [app], verify: { data: null, error } });
      expect(await verifySecondStepCode("123456")).toBe(expected);
    });
  }

  it("Auth not answering is 'try again later'; a login with no app has nothing to check", async () => {
    client({ listFactors: { data: null, error: { status: 500 } } });
    expect(await verifySecondStepCode("123456")).toBe("unavailable");
    const sbClient = client({ factors: [] });
    expect(await verifySecondStepCode("123456")).toBe("unavailable");
    expect(sbClient.auth.mfa.challengeAndVerify).not.toHaveBeenCalled();
  });
});

describe("setting up with Supabase Auth", () => {
  beforeEach(useSupabase);

  it("removes unfinished apps, starts a new authenticator app and returns its key and address", async () => {
    const sbClient = client({ factors: [{ id: "old-try", status: "unverified", factor_type: "totp" }] });
    expect(await startSecondStepSetup()).toEqual({ ok: true, key: "NEWKEYNEWKEYNEWK", uri: "otpauth://totp/x?secret=NEWKEYNEWKEYNEWK" });
    expect(sbClient.auth.mfa.unenroll).toHaveBeenCalledExactlyOnceWith({ factorId: "old-try" });
    expect(sbClient.auth.mfa.enroll).toHaveBeenCalledExactlyOnceWith({ factorType: "totp" });
    expect(sbClient.auth.mfa.unenroll.mock.invocationCallOrder[0]).toBeLessThan(sbClient.auth.mfa.enroll.mock.invocationCallOrder[0]);
  });

  it("is refused for a login that is not an admin, and for one that already has an app", async () => {
    let sbClient = client({ state: { data: [row({ listed: false })], error: null } });
    expect(await startSecondStepSetup()).toEqual({ ok: false, reason: "not_allowed" });
    expect(sbClient.auth.mfa.enroll).not.toHaveBeenCalled();
    sbClient = client({ state: { data: [row({ has_verified_factor: true, confirmed: true, recorded: true, aal2: true })], error: null } });
    expect(await startSecondStepSetup()).toEqual({ ok: false, reason: "not_allowed" });
    expect(sbClient.auth.mfa.enroll).not.toHaveBeenCalled();
  });

  it("a right first code sets the app up and records it for the admin", async () => {
    const sbClient = client({ factors: [{ id: "new-factor", status: "unverified", factor_type: "totp" }] });
    expect(await finishSecondStepSetup("123456")).toBe("on");
    expect(sbClient.auth.mfa.challengeAndVerify).toHaveBeenCalledExactlyOnceWith({ factorId: "new-factor", code: "123456" });
    expect(rpcNames(sbClient)).toContain("admin_confirm_own_second_step");
  });

  it("with the switch on, or an app recorded before, the admin waits for another admin", async () => {
    for (const message of ["second_step_required", "second_step_already_recorded"]) {
      client({ state: { data: [row({ required: true })], error: null }, factors: [{ id: "new-factor", status: "unverified", factor_type: "totp" }], confirmOwn: { data: null, error: { code: "PT409", message } } });
      expect(await finishSecondStepSetup("123456")).toBe("awaiting");
    }
  });

  it("a wrong first code records nothing", async () => {
    const sbClient = client({ factors: [{ id: "new-factor", status: "unverified", factor_type: "totp" }], verify: { data: null, error: { code: "mfa_verification_failed", status: 422 } } });
    expect(await finishSecondStepSetup("000000")).toBe("wrong");
    expect(rpcNames(sbClient)).not.toContain("admin_confirm_own_second_step");
  });

  it("recording that fails is 'try again'; the setup page asks again later", async () => {
    client({ factors: [{ id: "new-factor", status: "unverified", factor_type: "totp" }], confirmOwn: { data: null, error: { message: "TypeError: fetch failed" } } });
    expect(await finishSecondStepSetup("123456")).toBe("unavailable");
    client({});
    expect(await recordOwnSecondStep()).toBe("on");
  });
});

describe("a new password with Supabase Auth", () => {
  beforeEach(useSupabase);
  const recoveryAmr = () => [{ method: "recovery", timestamp: nowSec() }];

  async function resetCookie() {
    const { RECOVERY_COOKIE, recoveryCookieValue } = await import("./recovery");
    jar.set(RECOVERY_COOKIE, { value: recoveryCookieValue("ptc-admin-recovery:test-gate-secret-not-real", USER, Date.now()) });
  }

  it("a login with an authenticator app is asked for its code first, and Auth is not asked to save", async () => {
    const sbClient = client({ amr: recoveryAmr(), factors: [{ id: "factor-1", status: "verified", factor_type: "totp" }] });
    await resetCookie();
    expect(await recoverySessionState()).toBe("needs_code");
    expect(await updatePassword("a-new-password-123")).toBe("needs_code");
    expect(sbClient.auth.updateUser).not.toHaveBeenCalled();
  });

  it("a token without aal counts as not having passed the code", async () => {
    client({ aal: undefined, amr: recoveryAmr(), factors: [{ id: "factor-1", status: "verified", factor_type: "totp" }] });
    await resetCookie();
    expect(await recoverySessionState()).toBe("needs_code");
  });

  it("after the code (aal2) the password is saved", async () => {
    const sbClient = client({ aal: "aal2", amr: [...recoveryAmr(), { method: "totp", timestamp: nowSec() }], factors: [{ id: "factor-1", status: "verified", factor_type: "totp" }] });
    await resetCookie();
    expect(await recoverySessionState()).toBe("ok");
    expect(await updatePassword("a-new-password-123")).toBe("ok");
    expect(sbClient.auth.updateUser).toHaveBeenCalledExactlyOnceWith({ password: "a-new-password-123" });
    // no need to ask Auth for the apps once the token says aal2
    expect(sbClient.auth.mfa.listFactors).not.toHaveBeenCalled();
  });

  it("Auth answering insufficient_aal reads as 'the code first'", async () => {
    client({ amr: recoveryAmr(), update: { data: null, error: { code: "insufficient_aal", status: 401 } } });
    await resetCookie();
    expect(await updatePassword("a-new-password-123")).toBe("needs_code");
  });

  it("a login without an app sets a new password as before; Auth not answering about apps is 'try again'", async () => {
    client({ amr: recoveryAmr() });
    await resetCookie();
    expect(await recoverySessionState()).toBe("ok");
    expect(await updatePassword("a-new-password-123")).toBe("ok");
    client({ amr: recoveryAmr(), listFactors: { data: null, error: { status: 500 } } });
    await resetCookie();
    expect(await recoverySessionState()).toBe("unavailable");
    expect(await updatePassword("a-new-password-123")).toBe("unavailable");
  });
});
