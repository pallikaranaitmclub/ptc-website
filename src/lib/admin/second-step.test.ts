import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FakeStore, type FakeState } from "@/lib/forms/backend/fake";
import { FAKE_ADMIN, FAKE_HELPER, FAKE_MEMBER, FAKE_STEP_ADMIN, FAKE_STEP_ADMIN_KEY, FAKE_WAITING_ADMIN_KEY } from "./fake-users";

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
import { FAKE_SESSION_COOKIE, fakeSessionValue, fakeSetPassword } from "./fake-auth";
import { FakeAdminData } from "./fake-data";
import { fakeTestCodeAcceptedElsewhere } from "./fake-second-step";
import { adminGate } from "./guard";
import { ADMIN_MESSAGES } from "./messages";
import { finishSecondStepSetup, recordOwnSecondStep, startSecondStepSetup, verifySecondStepCode } from "./second-step";

/** The code step of the admin sign-in, and the one before a new password. */
const SIGN_IN = { markSession: true };
const NEW_PASSWORD = { markSession: false };
const GATE_SECRET = "test-gate-secret-not-real";
const FAKE_KEY = `ptc-fake-admin-session:${GATE_SECRET}`;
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

const codeFor = (key: string, at = NOW) => totpCode(key, at);
const wrongCodeFor = (key: string, at = NOW) => (codeFor(key, at) === "000000" ? "111111" : "000000");
const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
/** Moves the fixed test clock on. */
function later(ms: number): Date {
  const at = new Date(NOW.getTime() + ms);
  vi.stubEnv("PTC_TEST_NOW", at.toISOString());
  return at;
}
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
  it("an admin with two-step sign-in is asked for the app code on every way in: email code, new password, password sign-in", async () => {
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

    // with the app code the password may be set; the email-code session still does not open the admin pages,
    // and it is not recorded as a session the website checked
    expect(await verifySecondStepCode(codeFor(FAKE_STEP_ADMIN_KEY), NEW_PASSWORD)).toBe("ok");
    expect(store.state.second_step_sessions).toEqual([]);
    expect(await memberPasswordStep()).toEqual({ step: "password", email });
    expect(await setMemberPassword("a-new-password-123")).toBe("ok");
    expect(await state()).toBe("needs_password");

    // signing in with that password asks for the app code before anything else
    await signOut();
    expect(await signIn(email, "a-new-password-123", "token")).toBe("ok");
    expect(await state()).toBe("needs_second_step");
    expect(await adminGate()).toEqual({ ok: false, message: ADMIN_MESSAGES.needsSecondStep });
    expect(await verifySecondStepCode(wrongCodeFor(FAKE_STEP_ADMIN_KEY), SIGN_IN)).toBe("wrong");
    expect(await state()).toBe("needs_second_step");
    expect(seen).not.toContain("admin");

    // the right code opens the admin pages, and takes back its counted try
    expect(await verifySecondStepCode(codeFor(FAKE_STEP_ADMIN_KEY), SIGN_IN)).toBe("ok");
    expect(await state()).toBe("admin");
    expect(store.state.second_step_sessions.map((c) => c.user_id)).toEqual([FAKE_STEP_ADMIN.id]);
    expect(store.state.second_step_site_tries).toHaveLength(1); // the wrong code's
    expect((await adminGate()).ok).toBe(true);
  });

  it("an admin with two-step sign-in is asked for the app code after the password", async () => {
    useFake(confirmedRows(FAKE_STEP_ADMIN, FAKE_STEP_ADMIN_KEY));
    fakeSetPassword(FAKE_STEP_ADMIN.id, "another-password-123");
    expect(await signIn(FAKE_STEP_ADMIN.email, "another-password-123", "token")).toBe("ok");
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
    expect(access.step).toEqual({ listed: true, required: false, hasVerifiedFactor: false, confirmed: false, aal2: false, recorded: false, checked: false });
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
    // the first code counts as the website's check of this session; the entry carries the website's name
    expect(store.state.second_step_sessions.map((c) => c.user_id)).toEqual([FAKE_ADMIN.id]);
    expect(store.state.second_step_site_tries).toEqual([]);
    expect(decodeURIComponent(start.uri)).toContain("PTC website admin");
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
    await verifySecondStepCode(codeFor(FAKE_STEP_ADMIN_KEY), SIGN_IN);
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
    expect(await verifySecondStepCode(codeFor(FAKE_STEP_ADMIN_KEY), SIGN_IN)).toBe("ok");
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
    expect(await verifySecondStepCode(wrongCodeFor(FAKE_STEP_ADMIN_KEY), NEW_PASSWORD)).toBe("wrong");
    expect(await recoverySessionState()).toBe("needs_code");
    expect(await verifySecondStepCode(codeFor(FAKE_STEP_ADMIN_KEY), NEW_PASSWORD)).toBe("ok");
    expect(await recoverySessionState()).toBe("ok");
    // a reset session is never recorded as one the website checked
    expect(store.state.second_step_sessions).toEqual([]);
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

  describe("a login has 5 code checks in 15 minutes", () => {
    async function fiveWrong(check: (code: string) => Promise<string>, key: string) {
      for (let i = 0; i < 5; i++) expect(await check(wrongCodeFor(key))).toBe("wrong");
    }

    it("the admin sign-in: the 6th is refused, even with the right code, until 15 minutes have passed", async () => {
      const store = useFake(confirmedRows(FAKE_STEP_ADMIN, FAKE_STEP_ADMIN_KEY));
      await signIn(FAKE_STEP_ADMIN.email, FAKE_STEP_ADMIN.password, "token");
      await fiveWrong((c) => verifySecondStepCode(c, SIGN_IN), FAKE_STEP_ADMIN_KEY);
      expect(await verifySecondStepCode(codeFor(FAKE_STEP_ADMIN_KEY), SIGN_IN)).toBe("too_many");
      expect(await state()).toBe("needs_second_step");
      expect(store.state.second_step_site_tries).toHaveLength(5);
      const at = later(14 * MINUTE);
      expect(await verifySecondStepCode(codeFor(FAKE_STEP_ADMIN_KEY, at), SIGN_IN)).toBe("too_many");
      const after = later(16 * MINUTE);
      expect(await verifySecondStepCode(codeFor(FAKE_STEP_ADMIN_KEY, after), SIGN_IN)).toBe("ok");
      expect(await state()).toBe("admin");
    });

    it("the code before a new password, from a reset link", async () => {
      const store = useFake(confirmedRows(FAKE_STEP_ADMIN, FAKE_STEP_ADMIN_KEY));
      await requestPasswordReset(FAKE_STEP_ADMIN.email, "http://localhost/admin/auth/confirm", "token");
      const link = new URL(store.state.outbox.at(-1)!.text, "http://localhost");
      await confirmRecovery({ tokenHash: link.searchParams.get("token_hash"), type: "recovery", code: null });
      await fiveWrong((c) => verifySecondStepCode(c, NEW_PASSWORD), FAKE_STEP_ADMIN_KEY);
      expect(await verifySecondStepCode(codeFor(FAKE_STEP_ADMIN_KEY), NEW_PASSWORD)).toBe("too_many");
      expect(await recoverySessionState()).toBe("needs_code");
    });

    it("the code before a new password, after a member email code", async () => {
      const store = useFake(confirmedRows(FAKE_STEP_ADMIN, FAKE_STEP_ADMIN_KEY));
      await requestMemberCode(FAKE_STEP_ADMIN.email, "token");
      await verifyMemberCode(FAKE_STEP_ADMIN.email, lastCode(store));
      await fiveWrong((c) => verifySecondStepCode(c, NEW_PASSWORD), FAKE_STEP_ADMIN_KEY);
      expect(await verifySecondStepCode(codeFor(FAKE_STEP_ADMIN_KEY), NEW_PASSWORD)).toBe("too_many");
      expect(await memberPasswordStep()).toEqual({ step: "app_code", email: FAKE_STEP_ADMIN.email });
      expect(await setMemberPassword("a-new-password-123")).toBe("needs_code");
    });

    it("the first code when setting up", async () => {
      const store = useFake({ admin_users: [adminRow(FAKE_ADMIN)] });
      await signIn(FAKE_ADMIN.email, FAKE_ADMIN.password, "token");
      const start = await startSecondStepSetup();
      if (!start.ok) throw new Error(start.reason);
      await fiveWrong(finishSecondStepSetup, start.key);
      expect(await finishSecondStepSetup(codeFor(start.key))).toBe("too_many");
      expect(store.state.mfa_factors[0].status).toBe("unverified");
      expect(store.state.admin_users[0].second_step_factor_id).toBeUndefined();
    });

    it("the checks are per login", async () => {
      const store = useFake({ ...confirmedRows(FAKE_STEP_ADMIN, FAKE_STEP_ADMIN_KEY) });
      await signIn(FAKE_STEP_ADMIN.email, FAKE_STEP_ADMIN.password, "token");
      await fiveWrong((c) => verifySecondStepCode(c, SIGN_IN), FAKE_STEP_ADMIN_KEY);
      expect(new Set(store.state.second_step_site_tries.map((t) => t.user_id))).toEqual(new Set([FAKE_STEP_ADMIN.id]));
    });
  });

  it("a session that passed the app code without the website's check is asked for the code again", async () => {
    useFake(confirmedRows(FAKE_STEP_ADMIN, FAKE_STEP_ADMIN_KEY));
    jar.set(FAKE_SESSION_COOKIE, { value: fakeSessionValue(FAKE_KEY, FAKE_STEP_ADMIN.id, "password", NOW, NOW) });
    const access = await getAdminAccessForAction();
    expect(access.step).toMatchObject({ aal2: true, confirmed: true, checked: false });
    expect(await state()).toBe("needs_second_step");
    expect((await adminGate()).ok).toBe(false);
    expect(await verifySecondStepCode(codeFor(FAKE_STEP_ADMIN_KEY), SIGN_IN)).toBe("ok");
    expect(await state()).toBe("admin");
  });

  it("the admin sign-in code step records only a session signed in with the password", async () => {
    const store = useFake(confirmedRows(FAKE_STEP_ADMIN, FAKE_STEP_ADMIN_KEY));
    await requestMemberCode(FAKE_STEP_ADMIN.email, "token");
    await verifyMemberCode(FAKE_STEP_ADMIN.email, lastCode(store));
    expect(await verifySecondStepCode(codeFor(FAKE_STEP_ADMIN_KEY), SIGN_IN)).toBe("ok");
    expect(store.state.second_step_sessions).toEqual([]);
    expect(await state()).toBe("needs_password");
  });

  it("30 days after the code, the same device is asked for it again", async () => {
    useFake(confirmedRows(FAKE_STEP_ADMIN, FAKE_STEP_ADMIN_KEY));
    await signIn(FAKE_STEP_ADMIN.email, FAKE_STEP_ADMIN.password, "token");
    await verifySecondStepCode(codeFor(FAKE_STEP_ADMIN_KEY), SIGN_IN);
    later(29 * DAY);
    expect(await state()).toBe("admin");
    const at = later(31 * DAY);
    expect(await state()).toBe("needs_second_step");
    expect(await verifySecondStepCode(codeFor(FAKE_STEP_ADMIN_KEY, at), SIGN_IN)).toBe("ok");
    expect(await state()).toBe("admin");
  });

  describe("a code accepted for the login somewhere other than the website's code step", () => {
    const ELSEWHERE = "c0de0000-0000-4000-8000-0000000000e1";

    it("the admin sign-in code step says to wait, for 15 minutes; then it works", async () => {
      const store = useFake(confirmedRows(FAKE_STEP_ADMIN, FAKE_STEP_ADMIN_KEY));
      await signIn(FAKE_STEP_ADMIN.email, FAKE_STEP_ADMIN.password, "token");
      fakeTestCodeAcceptedElsewhere(store, FAKE_STEP_ADMIN.id, NOW, ELSEWHERE);
      expect(await verifySecondStepCode(codeFor(FAKE_STEP_ADMIN_KEY), SIGN_IN)).toBe("too_many");
      // no try was counted, no code check was started, no session recorded
      expect(store.state.second_step_site_tries).toEqual([]);
      expect(store.state.mfa_challenges.map((c) => c.id)).toEqual([ELSEWHERE]);
      expect(store.state.second_step_sessions).toEqual([]);
      expect(await state()).toBe("needs_second_step");
      const at = later(14 * MINUTE);
      expect(await verifySecondStepCode(codeFor(FAKE_STEP_ADMIN_KEY, at), SIGN_IN)).toBe("too_many");
      const after = later(16 * MINUTE);
      expect(await verifySecondStepCode(codeFor(FAKE_STEP_ADMIN_KEY, after), SIGN_IN)).toBe("ok");
      expect(await state()).toBe("admin");
      expect(seen).toEqual(["needs_second_step", "admin"]);
    });

    it("accepted between the counted try and the website's own check: the session is not recorded and the try stays counted", async () => {
      const store = useFake(confirmedRows(FAKE_STEP_ADMIN, FAKE_STEP_ADMIN_KEY));
      await signIn(FAKE_STEP_ADMIN.email, FAKE_STEP_ADMIN.password, "token");
      // the store answers the try first, then holds the other accepted code
      const persist = store.persist.bind(store);
      let added = false;
      store.persist = () => {
        if (!added && store.state.second_step_site_tries.length === 1) {
          added = true;
          fakeTestCodeAcceptedElsewhere(store, FAKE_STEP_ADMIN.id, NOW, ELSEWHERE);
        }
        persist();
      };
      expect(await verifySecondStepCode(codeFor(FAKE_STEP_ADMIN_KEY), SIGN_IN)).toBe("unavailable");
      expect(store.state.second_step_sessions).toEqual([]);
      expect(store.state.second_step_site_tries).toHaveLength(1);
      expect(await state()).toBe("needs_second_step");
      expect(seen).not.toContain("admin");
    });

    it("the code before a new password says to wait too, on the reset link and on the member page", async () => {
      const store = useFake(confirmedRows(FAKE_STEP_ADMIN, FAKE_STEP_ADMIN_KEY));
      await requestPasswordReset(FAKE_STEP_ADMIN.email, "http://localhost/admin/auth/confirm", "token");
      const link = new URL(store.state.outbox.at(-1)!.text, "http://localhost");
      await confirmRecovery({ tokenHash: link.searchParams.get("token_hash"), type: "recovery", code: null });
      fakeTestCodeAcceptedElsewhere(store, FAKE_STEP_ADMIN.id, NOW, ELSEWHERE);
      expect(await verifySecondStepCode(codeFor(FAKE_STEP_ADMIN_KEY), NEW_PASSWORD)).toBe("too_many");
      expect(await recoverySessionState()).toBe("needs_code");
      jar.clear();
      await requestMemberCode(FAKE_STEP_ADMIN.email, "token");
      await verifyMemberCode(FAKE_STEP_ADMIN.email, lastCode(store));
      expect(await verifySecondStepCode(codeFor(FAKE_STEP_ADMIN_KEY), NEW_PASSWORD)).toBe("too_many");
      expect(await setMemberPassword("a-new-password-123")).toBe("needs_code");
    });
  });

  it("the code step on two devices within 15 minutes: both are admins", async () => {
    const store = useFake(confirmedRows(FAKE_STEP_ADMIN, FAKE_STEP_ADMIN_KEY));
    await signIn(FAKE_STEP_ADMIN.email, FAKE_STEP_ADMIN.password, "token");
    expect(await verifySecondStepCode(codeFor(FAKE_STEP_ADMIN_KEY), SIGN_IN)).toBe("ok");
    const first = jar.get(FAKE_SESSION_COOKIE)!;
    jar.clear();
    const at = later(MINUTE);
    await signIn(FAKE_STEP_ADMIN.email, FAKE_STEP_ADMIN.password, "token");
    expect(await verifySecondStepCode(codeFor(FAKE_STEP_ADMIN_KEY, at), SIGN_IN)).toBe("ok");
    expect(await state()).toBe("admin");
    jar.set(FAKE_SESSION_COOKIE, first);
    expect(await state()).toBe("admin");
    // each code check is the website's own and is recorded once, with the app
    expect(store.state.second_step_passed_challenges.map((p) => p.challenge_id).sort()).toEqual(store.state.mfa_challenges.map((c) => c.id).sort());
    expect(store.state.second_step_sessions.map((c) => c.factor_id)).toEqual([FACTOR, FACTOR]);
  });

  it("a session checked with an app the login no longer has is asked for the code again", async () => {
    const NEW_APP = "fac00000-0000-4000-8000-0000000000bb";
    const store = useFake(confirmedRows(FAKE_STEP_ADMIN, FAKE_STEP_ADMIN_KEY));
    await signIn(FAKE_STEP_ADMIN.email, FAKE_STEP_ADMIN.password, "token");
    await verifySecondStepCode(codeFor(FAKE_STEP_ADMIN_KEY), SIGN_IN);
    expect(await state()).toBe("admin");
    // the owner took the app away, the admin set up a new one and another admin confirmed it
    store.state.mfa_factors = [{ id: NEW_APP, user_id: FAKE_STEP_ADMIN.id, status: "verified", factor_type: "totp", created_at: NOW.toISOString(), secret: FAKE_WAITING_ADMIN_KEY }];
    store.state.admin_users[0].second_step_factor_id = NEW_APP;
    expect(await state()).toBe("needs_second_step");
    expect(await verifySecondStepCode(codeFor(FAKE_WAITING_ADMIN_KEY), SIGN_IN)).toBe("ok");
    expect(await state()).toBe("admin");
    expect(store.state.second_step_sessions.at(-1)!.factor_id).toBe(NEW_APP);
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

type StateRow = { listed: boolean; required: boolean | null; has_verified_factor: boolean | null; confirmed: boolean | null; aal2: boolean | null; recorded: boolean | null; checked?: boolean | null };
const row = (over: Partial<StateRow> = {}): StateRow => ({ listed: true, required: false, has_verified_factor: false, confirmed: false, aal2: false, recorded: false, checked: false, ...over });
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
    beginTry: Reply;
    passed: Reply;
    /** The answers of admin_second_step_passed call by call (the last one repeats); "throw" is a request that never got an answer. */
    passedInTurn: (Reply | "throw")[];
    challenge: Reply;
  }> = {},
) {
  const factors = over.factors ?? [];
  let passedCalls = 0;
  const claims = { sub: USER, email: "someone@example.com", amr: over.amr ?? [{ method: "password", timestamp: nowSec() }], ...("aal" in over ? (over.aal ? { aal: over.aal } : {}) : { aal: "aal1" }) };
  const c = {
    auth: {
      getClaims: vi.fn(async () => ({ data: { claims }, error: null })),
      updateUser: vi.fn(async () => over.update ?? { data: {}, error: null }),
      mfa: {
        listFactors: vi.fn(async () => over.listFactors ?? { data: { all: factors, totp: factors.filter((f) => f.status === "verified" && f.factor_type === "totp") }, error: null }),
        // the website starts its own challenge and checks the code for it; the one-call form is not used
        challengeAndVerify: vi.fn(),
        challenge: vi.fn<(args: unknown) => Promise<Reply>>(async () => over.challenge ?? { data: { id: CHALLENGE_ID, type: "totp", expires_at: nowSec() + 300 }, error: null }),
        verify: vi.fn<(args: unknown) => Promise<Reply>>(async () => over.verify ?? { data: {}, error: null }),
        enroll: vi.fn(async () => over.enroll ?? { data: { id: "new-factor", type: "totp", totp: { secret: "NEWKEYNEWKEYNEWK", uri: "otpauth://totp/x?secret=NEWKEYNEWKEYNEWK", qr_code: "ignored" } }, error: null }),
        unenroll: vi.fn(async () => over.unenroll ?? { data: {}, error: null }),
      },
    },
    rpc: vi.fn<(name: string, args?: unknown) => Promise<Reply>>(async (name) => {
      if (name === "admin_second_step_state") return over.state ?? { data: [row()], error: null };
      if (name === "is_admin") return over.isAdmin ?? { data: true, error: null };
      if (name === "admin_confirm_own_second_step") return over.confirmOwn ?? { data: null, error: null };
      if (name === "admin_list_admins") return over.listAdmins ?? { data: [], error: null };
      if (name === "admin_second_step_begin_try") return over.beginTry ?? { data: true, error: null };
      if (name === "admin_second_step_passed" && over.passedInTurn) {
        const answer = over.passedInTurn[Math.min(passedCalls++, over.passedInTurn.length - 1)];
        if (answer === "throw") throw new TypeError("fetch failed");
        return answer;
      }
      if (name === "admin_second_step_passed") return over.passed ?? { data: null, error: null };
      return { data: null, error: { code: "PGRST202", message: `no ${name}` } };
    }),
  };
  sb.client = c;
  return c;
}

/** The id Supabase Auth gives the website's challenge in these tests. */
const CHALLENGE_ID = "c0de0000-0000-4000-8000-000000000001";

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
    { name: "an app recorded, session with the code, checked by the website: an admin", state: { has_verified_factor: true, confirmed: true, recorded: true, aal2: true, checked: true }, expected: "admin", asksIsAdmin: true },
    { name: "an app recorded, session with the code, not checked by the website: the code step", state: { has_verified_factor: true, confirmed: true, recorded: true, aal2: true, checked: false }, expected: "needs_second_step", asksIsAdmin: false },
    { name: "an app recorded, session with the code, on a database that does not say 'checked' yet: as before, is_admin() decides", state: { has_verified_factor: true, confirmed: true, recorded: true, aal2: true, checked: undefined }, expected: "admin", asksIsAdmin: true },
    { name: "switch on, no app: set up first", state: { required: true }, expected: "needs_setup", asksIsAdmin: false },
    { name: "switch on, app set up, not confirmed: waits for another admin", state: { required: true, has_verified_factor: true, aal2: true, checked: true }, expected: "awaiting_confirmation", asksIsAdmin: false },
    { name: "an app was recorded and is gone: set up again", state: { recorded: true }, expected: "needs_setup", asksIsAdmin: false },
    { name: "an app was recorded, a new one is set up: waits for another admin, switch off", state: { recorded: true, has_verified_factor: true, aal2: true, checked: true }, expected: "awaiting_confirmation", asksIsAdmin: false },
    { name: "an app set up with the code passed, nothing recorded, switch off: finishes on the setup page", state: { has_verified_factor: true, aal2: true, checked: true }, expected: "needs_setup", asksIsAdmin: false },
    { name: "not in admin_users: not an admin", state: { listed: false, required: null, has_verified_factor: null, confirmed: null, aal2: null, recorded: null }, expected: "not_admin", asksIsAdmin: false },
    { name: "the database says no in the end: not an admin", state: {}, isAdmin: false, expected: "not_admin", asksIsAdmin: true },
  ];
  for (const c of cases) {
    it(c.name, async () => {
      const stateRow: Record<string, unknown> = row(c.state);
      if ("checked" in c.state && c.state.checked === undefined) delete stateRow.checked;
      const sbClient = client({ state: { data: [stateRow], error: null }, isAdmin: { data: c.isAdmin ?? true, error: null } });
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

/** Every call to the database and to Supabase Auth, in order. */
const order = (c: ReturnType<typeof client>) =>
  [
    ...c.rpc.mock.calls.map((call, i) => ({ at: c.rpc.mock.invocationCallOrder[i], what: call[0] as string })),
    ...c.auth.mfa.challenge.mock.invocationCallOrder.map((at) => ({ at, what: "auth: challenge" })),
    ...c.auth.mfa.verify.mock.invocationCallOrder.map((at) => ({ at, what: "auth: verify" })),
    ...c.auth.mfa.listFactors.mock.invocationCallOrder.map((at) => ({ at, what: "auth: list apps" })),
    ...c.auth.getClaims.mock.invocationCallOrder.map((at) => ({ at, what: "auth: claims" })),
  ]
    .sort((x, y) => x.at - y.at)
    .map((x) => x.what);

describe("the code step with Supabase Auth", () => {
  beforeEach(useSupabase);
  const app = { id: "factor-1", status: "verified", factor_type: "totp" };

  const GATE = { p_gate: GATE_SECRET };

  it("counts the try, starts its own challenge for the login's app, checks the code for it (spaces ignored), then tells the database which challenge passed", async () => {
    const sbClient = client({ factors: [{ id: "factor-0", status: "unverified", factor_type: "totp" }, app] });
    expect(await verifySecondStepCode(" 123 456 ", SIGN_IN)).toBe("ok");
    expect(sbClient.auth.mfa.challenge).toHaveBeenCalledExactlyOnceWith({ factorId: "factor-1" });
    expect(sbClient.auth.mfa.verify).toHaveBeenCalledExactlyOnceWith({ factorId: "factor-1", challengeId: CHALLENGE_ID, code: "123456" });
    expect(sbClient.auth.mfa.challengeAndVerify).not.toHaveBeenCalled();
    // the database is told right after Auth accepts: nothing comes between the two
    expect(order(sbClient)).toEqual(["auth: claims", "admin_second_step_begin_try", "auth: list apps", "auth: challenge", "auth: verify", "admin_second_step_passed"]);
    expect(sbClient.rpc).toHaveBeenNthCalledWith(1, "admin_second_step_begin_try", GATE);
    expect(sbClient.rpc).toHaveBeenNthCalledWith(2, "admin_second_step_passed", { ...GATE, p_mark_session: true, p_challenge_id: CHALLENGE_ID });
  });

  it("the challenge id Supabase Auth returned is the one sent to the database, on the sign-in and before a new password", async () => {
    for (const [purpose, mark] of [
      [SIGN_IN, true],
      [NEW_PASSWORD, false],
    ] as const) {
      const id = `c0de0000-0000-4000-8000-0000000000${mark ? "a1" : "b2"}`;
      const sbClient = client({ factors: [app], challenge: { data: { id }, error: null } });
      expect(await verifySecondStepCode("123456", purpose)).toBe("ok");
      expect(sbClient.auth.mfa.verify).toHaveBeenCalledExactlyOnceWith({ factorId: "factor-1", challengeId: id, code: "123456" });
      expect(sbClient.rpc).toHaveBeenLastCalledWith("admin_second_step_passed", { ...GATE, p_mark_session: mark, p_challenge_id: id });
      expect(order(sbClient).slice(-2)).toEqual(["auth: verify", "admin_second_step_passed"]);
    }
  });

  describe("when the database does not answer the pass", () => {
    const NO_ANSWER: Reply = { data: null, error: { message: "TypeError: fetch failed" } };
    const YES: Reply = { data: null, error: null };
    const REFUSED: Reply = { data: null, error: { code: "42501", message: "not_allowed" } };
    const passCalls = (c: ReturnType<typeof client>) => c.rpc.mock.calls.filter((call) => call[0] === "admin_second_step_passed").map((call) => call[1]);
    const SENT = { p_gate: GATE_SECRET, p_mark_session: true, p_challenge_id: CHALLENGE_ID };
    const newApp = { id: "new-factor", status: "unverified", factor_type: "totp" };

    it.each([["an error answer", NO_ANSWER], ["no answer at all", "throw" as const], ["a server error", { data: null, error: { code: "57014", message: "canceling statement due to statement timeout" } } as Reply]])(
      "the pass is sent once more with the same challenge (%s), and a yes then is a yes: sign-in and setup",
      async (_name, first) => {
        let sbClient = client({ factors: [app], passedInTurn: [first, YES] });
        expect(await verifySecondStepCode("123456", SIGN_IN)).toBe("ok");
        expect(passCalls(sbClient)).toEqual([SENT, SENT]);
        expect(sbClient.auth.mfa.challenge).toHaveBeenCalledTimes(1);
        expect(sbClient.auth.mfa.verify).toHaveBeenCalledTimes(1);
        sbClient = client({ factors: [newApp], passedInTurn: [first, YES] });
        expect(await finishSecondStepSetup("123456")).toBe("on");
        expect(passCalls(sbClient)).toEqual([SENT, SENT]);
        expect(sbClient.auth.mfa.verify).toHaveBeenCalledTimes(1);
      },
    );

    it("twice without an answer is 'try again': two sends, no third, and at setup the app is not recorded", async () => {
      let sbClient = client({ factors: [app], passedInTurn: [NO_ANSWER, "throw", YES] });
      expect(await verifySecondStepCode("123456", SIGN_IN)).toBe("unavailable");
      expect(passCalls(sbClient)).toHaveLength(2);
      sbClient = client({ factors: [newApp], passedInTurn: ["throw", NO_ANSWER, YES] });
      expect(await finishSecondStepSetup("123456")).toBe("unavailable");
      expect(passCalls(sbClient)).toHaveLength(2);
      expect(rpcNames(sbClient)).not.toContain("admin_confirm_own_second_step");
    });

    it("a refusal is an answer: it is not sent again, on sign-in or setup", async () => {
      let sbClient = client({ factors: [app], passedInTurn: [REFUSED, YES] });
      expect(await verifySecondStepCode("123456", SIGN_IN)).toBe("unavailable");
      expect(passCalls(sbClient)).toHaveLength(1);
      sbClient = client({ factors: [newApp], passedInTurn: [REFUSED, YES] });
      expect(await finishSecondStepSetup("123456")).toBe("unavailable");
      expect(passCalls(sbClient)).toHaveLength(1);
      expect(rpcNames(sbClient)).not.toContain("admin_confirm_own_second_step");
    });

    it("a refusal on the second send is 'try again'", async () => {
      const sbClient = client({ factors: [app], passedInTurn: [NO_ANSWER, REFUSED] });
      expect(await verifySecondStepCode("123456", NEW_PASSWORD)).toBe("unavailable");
      expect(passCalls(sbClient)).toHaveLength(2);
    });
  });

  it("a code Auth does not accept, or a challenge Auth does not start, tells the database nothing", async () => {
    for (const error of [{ code: "mfa_verification_failed", status: 422 }, { code: "mfa_challenge_expired", status: 422 }, { code: "over_request_rate_limit", status: 429 }, { code: "unexpected_failure", status: 500 }]) {
      const sbClient = client({ factors: [app], verify: { data: null, error } });
      await verifySecondStepCode("123456", SIGN_IN);
      expect(rpcNames(sbClient)).toEqual(["admin_second_step_begin_try"]);
    }
    let sbClient = client({ factors: [app], challenge: { data: null, error: { code: "unexpected_failure", status: 500 } } });
    expect(await verifySecondStepCode("123456", SIGN_IN)).toBe("unavailable");
    expect(sbClient.auth.mfa.verify).not.toHaveBeenCalled();
    expect(rpcNames(sbClient)).toEqual(["admin_second_step_begin_try"]);
    sbClient = client({ factors: [app], challenge: { data: {}, error: null } });
    expect(await verifySecondStepCode("123456", SIGN_IN)).toBe("unavailable");
    expect(sbClient.auth.mfa.verify).not.toHaveBeenCalled();
  });

  it("before a new password the session is never recorded as checked", async () => {
    const sbClient = client({ amr: [{ method: "recovery", timestamp: nowSec() }], factors: [app] });
    expect(await verifySecondStepCode("123456", NEW_PASSWORD)).toBe("ok");
    expect(sbClient.rpc).toHaveBeenLastCalledWith("admin_second_step_passed", { ...GATE, p_mark_session: false, p_challenge_id: CHALLENGE_ID });
  });

  it("the admin sign-in code step records only a session signed in with the password", async () => {
    for (const method of ["recovery", "otp"]) {
      const sbClient = client({ amr: [{ method, timestamp: nowSec() }], factors: [app] });
      expect(await verifySecondStepCode("123456", SIGN_IN)).toBe("ok");
      expect(sbClient.rpc).toHaveBeenLastCalledWith("admin_second_step_passed", { ...GATE, p_mark_session: false, p_challenge_id: CHALLENGE_ID });
    }
  });

  it("a 6th code within 15 minutes is refused without asking Auth, on the sign-in and before a new password", async () => {
    for (const purpose of [SIGN_IN, NEW_PASSWORD]) {
      const sbClient = client({ factors: [app], beginTry: { data: false, error: null } });
      expect(await verifySecondStepCode("123456", purpose)).toBe("too_many");
      expect(sbClient.auth.mfa.listFactors).not.toHaveBeenCalled();
      expect(sbClient.auth.mfa.challenge).not.toHaveBeenCalled();
    expect(sbClient.auth.mfa.verify).not.toHaveBeenCalled();
      expect(rpcNames(sbClient)).toEqual(["admin_second_step_begin_try"]);
    }
  });

  it("a wrong code keeps its counted try", async () => {
    const sbClient = client({ factors: [app], verify: { data: null, error: { code: "mfa_verification_failed", status: 422 } } });
    expect(await verifySecondStepCode("000000", SIGN_IN)).toBe("wrong");
    expect(rpcNames(sbClient)).toEqual(["admin_second_step_begin_try"]);
  });

  it("when the database cannot count the try, or cannot record the pass, it is 'try again' and Auth's answer opens nothing", async () => {
    let sbClient = client({ factors: [app], beginTry: { data: null, error: { code: "42501", message: "not_allowed" } } });
    expect(await verifySecondStepCode("123456", SIGN_IN)).toBe("unavailable");
    expect(sbClient.auth.mfa.challenge).not.toHaveBeenCalled();
    expect(sbClient.auth.mfa.verify).not.toHaveBeenCalled();
    sbClient = client({ factors: [app], beginTry: { data: null, error: MISSING_FUNCTION } });
    expect(await verifySecondStepCode("123456", NEW_PASSWORD)).toBe("unavailable");
    expect(sbClient.auth.mfa.challenge).not.toHaveBeenCalled();
    expect(sbClient.auth.mfa.verify).not.toHaveBeenCalled();
    sbClient = client({ factors: [app], passed: { data: null, error: { code: "42501", message: "not_allowed" } } });
    expect(await verifySecondStepCode("123456", SIGN_IN)).toBe("unavailable");
  });

  it("without the gate secret nothing is checked, and the secret is never logged", async () => {
    const spies = (["log", "info", "warn", "error"] as const).map((m) => vi.spyOn(console, m).mockImplementation(() => {}));
    let sbClient = client({ factors: [app], passed: { data: null, error: { code: "42501", message: "not_allowed" } } });
    await verifySecondStepCode("123456", SIGN_IN);
    expect(JSON.stringify([logged, spies.flatMap((sp) => sp.mock.calls)])).not.toContain(GATE_SECRET);
    for (const sp of spies) sp.mockRestore();
    vi.stubEnv("FORMS_GATE_SECRET", "");
    sbClient = client({ factors: [app] });
    expect(await verifySecondStepCode("123456", SIGN_IN)).toBe("unavailable");
    expect(await finishSecondStepSetup("123456")).toBe("unavailable");
    expect(sbClient.rpc).not.toHaveBeenCalled();
    expect(sbClient.auth.mfa.challenge).not.toHaveBeenCalled();
    expect(sbClient.auth.mfa.verify).not.toHaveBeenCalled();
  });

  const answers: [string, { code?: string; status?: number }, string][] = [
    ["a wrong code", { code: "mfa_verification_failed", status: 422 }, "wrong"],
    ["a challenge that ran out", { code: "mfa_challenge_expired", status: 422 }, "try_again"],
    ["a request from another network address", { code: "mfa_ip_address_mismatch", status: 422 }, "try_again"],
    ["a try the Auth hook turned down", { code: "mfa_verification_rejected", status: 403 }, "too_many"],
    ["too many tries", { code: "over_request_rate_limit", status: 429 }, "too_many"],
    ["anything else", { code: "unexpected_failure", status: 500 }, "unavailable"],
  ];
  for (const [name, error, expected] of answers) {
    it(`${name} reads as "${expected}"`, async () => {
      client({ factors: [app], verify: { data: null, error } });
      expect(await verifySecondStepCode("123456", SIGN_IN)).toBe(expected);
    });
  }

  it("Auth not answering is 'try again later'; a login with no app has nothing to check", async () => {
    client({ listFactors: { data: null, error: { status: 500 } } });
    expect(await verifySecondStepCode("123456", SIGN_IN)).toBe("unavailable");
    const sbClient = client({ factors: [] });
    expect(await verifySecondStepCode("123456", SIGN_IN)).toBe("unavailable");
    expect(sbClient.auth.mfa.challenge).not.toHaveBeenCalled();
    expect(sbClient.auth.mfa.verify).not.toHaveBeenCalled();
  });
});

describe("setting up with Supabase Auth", () => {
  beforeEach(useSupabase);

  it("removes unfinished apps, starts a new authenticator app and returns its key and address", async () => {
    const sbClient = client({ factors: [{ id: "old-try", status: "unverified", factor_type: "totp" }] });
    // replaced: an unfinished app was removed, so the key is a new one
    expect(await startSecondStepSetup()).toEqual({ ok: true, key: "NEWKEYNEWKEYNEWK", uri: "otpauth://totp/x?secret=NEWKEYNEWKEYNEWK", replaced: true });
    client({ factors: [] });
    expect(await startSecondStepSetup()).toMatchObject({ ok: true, replaced: false });
    expect(sbClient.auth.mfa.unenroll).toHaveBeenCalledExactlyOnceWith({ factorId: "old-try" });
    // the entry in the admin's app is named after the website
    expect(sbClient.auth.mfa.enroll).toHaveBeenCalledExactlyOnceWith({ factorType: "totp", issuer: "PTC website admin" });
    expect(sbClient.auth.mfa.unenroll.mock.invocationCallOrder[0]).toBeLessThan(sbClient.auth.mfa.enroll.mock.invocationCallOrder[0]);
  });

  it("is refused for a login that is not an admin, and for one that already has an app", async () => {
    let sbClient = client({ state: { data: [row({ listed: false })], error: null } });
    expect(await startSecondStepSetup()).toEqual({ ok: false, reason: "not_allowed" });
    expect(sbClient.auth.mfa.enroll).not.toHaveBeenCalled();
    sbClient = client({ state: { data: [row({ has_verified_factor: true, confirmed: true, recorded: true, aal2: true, checked: true })], error: null } });
    expect(await startSecondStepSetup()).toEqual({ ok: false, reason: "not_allowed" });
    expect(sbClient.auth.mfa.enroll).not.toHaveBeenCalled();
  });

  it("a right first code sets the app up and records it for the admin", async () => {
    const sbClient = client({ factors: [{ id: "new-factor", status: "unverified", factor_type: "totp" }] });
    expect(await finishSecondStepSetup("123456")).toBe("on");
    expect(sbClient.auth.mfa.challenge).toHaveBeenCalledExactlyOnceWith({ factorId: "new-factor" });
    expect(sbClient.auth.mfa.verify).toHaveBeenCalledExactlyOnceWith({ factorId: "new-factor", challengeId: CHALLENGE_ID, code: "123456" });
    expect(sbClient.auth.mfa.challengeAndVerify).not.toHaveBeenCalled();
    // the try is counted, the database is told which challenge passed right after Auth accepts, then the app is recorded
    expect(order(sbClient).slice(-5)).toEqual(["admin_second_step_begin_try", "auth: challenge", "auth: verify", "admin_second_step_passed", "admin_confirm_own_second_step"]);
    expect(sbClient.rpc).toHaveBeenCalledWith("admin_second_step_begin_try", { p_gate: GATE_SECRET });
    expect(sbClient.rpc).toHaveBeenCalledWith("admin_second_step_passed", { p_gate: GATE_SECRET, p_mark_session: true, p_challenge_id: CHALLENGE_ID });
  });

  it("a 6th first code within 15 minutes is refused without asking Auth", async () => {
    const sbClient = client({ factors: [{ id: "new-factor", status: "unverified", factor_type: "totp" }], beginTry: { data: false, error: null } });
    expect(await finishSecondStepSetup("123456")).toBe("too_many");
    expect(sbClient.auth.mfa.challenge).not.toHaveBeenCalled();
    expect(sbClient.auth.mfa.verify).not.toHaveBeenCalled();
    expect(rpcNames(sbClient)).not.toContain("admin_confirm_own_second_step");
  });

  it("when the session cannot be recorded as checked, the app is not recorded either", async () => {
    const sbClient = client({ factors: [{ id: "new-factor", status: "unverified", factor_type: "totp" }], passed: { data: null, error: { message: "TypeError: fetch failed" } } });
    expect(await finishSecondStepSetup("123456")).toBe("unavailable");
    expect(rpcNames(sbClient)).not.toContain("admin_confirm_own_second_step");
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
    expect(rpcNames(sbClient)).not.toContain("admin_second_step_passed");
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
