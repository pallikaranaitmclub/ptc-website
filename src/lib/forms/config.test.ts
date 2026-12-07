import { describe, expect, it } from "vitest";
import { E2E_FAKE_FLAG, isTurnstileTestKey, readFormsConfig, selectBackendKind, turnstileTestKeysAllowed } from "./config";

const FULL = {
  FORMS_GATE_SECRET: "test-gate-secret-not-real",
  IP_HASH_SALT: "test-salt-not-real",
  TURNSTILE_SECRET_KEY: "0x4AAAAAAAnot-a-real-secret",
  NEXT_PUBLIC_SUPABASE_URL: "https://example.supabase.co",
  NEXT_PUBLIC_SUPABASE_ANON_KEY: "test-anon-key-not-real",
};

describe("backend selector (F7)", () => {
  it("uses Supabase by default", () => {
    expect(selectBackendKind({})).toBe("supabase");
  });

  it("allows the fake in development and tests", () => {
    expect(selectBackendKind({ PTC_BACKEND: "fake", NODE_ENV: "development" })).toBe("fake");
    expect(selectBackendKind({ PTC_BACKEND: "fake", NODE_ENV: "test" })).toBe("fake");
  });

  it("refuses the fake on a Vercel production deploy, even with the test flag", () => {
    expect(() => selectBackendKind({ PTC_BACKEND: "fake", VERCEL_ENV: "production" })).toThrow(/not allowed/);
    expect(() =>
      selectBackendKind({ PTC_BACKEND: "fake", VERCEL_ENV: "production", NODE_ENV: "production", [E2E_FAKE_FLAG]: "1" }),
    ).toThrow(/not allowed/);
  });

  it("refuses the fake in a production build without the test flag", () => {
    expect(() => selectBackendKind({ PTC_BACKEND: "fake", NODE_ENV: "production" })).toThrow(/not allowed/);
    expect(selectBackendKind({ PTC_BACKEND: "fake", NODE_ENV: "production", [E2E_FAKE_FLAG]: "1" })).toBe("fake");
  });

  it("refuses unknown backends", () => {
    expect(() => selectBackendKind({ PTC_BACKEND: "sqlite" })).toThrow(/PTC_BACKEND/);
  });
});

describe("readFormsConfig (F7)", () => {
  it("fails closed and names missing settings", () => {
    const rest: Record<string, string | undefined> = { ...FULL, FORMS_GATE_SECRET: undefined, NEXT_PUBLIC_SUPABASE_URL: undefined };
    expect(readFormsConfig(rest)).toEqual({ ok: false, missing: ["FORMS_GATE_SECRET", "NEXT_PUBLIC_SUPABASE_URL"] });
  });

  it("treats blank values as missing", () => {
    expect(readFormsConfig({ ...FULL, IP_HASH_SALT: "  " })).toEqual({ ok: false, missing: ["IP_HASH_SALT"] });
  });

  it("does not need Supabase settings for the fake", () => {
    const r = readFormsConfig({ PTC_BACKEND: "fake", FORMS_GATE_SECRET: "g", IP_HASH_SALT: "s", TURNSTILE_SECRET_KEY: "t" });
    expect(r.ok && r.config.backend).toBe("fake");
  });

  it("turns mail off unless key, sender and recipient are all set", () => {
    const r = readFormsConfig({ ...FULL, VPM_ALERT_EMAIL: "vpm@example.com", ALERT_FROM_EMAIL: "site@example.com" });
    expect(r.ok && r.config.mail).toBeNull();
    const r2 = readFormsConfig({ ...FULL, VPM_ALERT_EMAIL: "vpm@example.com", ALERT_FROM_EMAIL: "site@example.com", RESEND_API_KEY: "re_test" });
    expect(r2.ok && r2.config.mail).toEqual({ apiKey: "re_test", from: "site@example.com", to: "vpm@example.com" });
  });
});

describe("Turnstile test keys (round 1, fix 1)", () => {
  const TEST_SECRETS = ["1x0000000000000000000000000000000AA", "2x0000000000000000000000000000000AA", "3x0000000000000000000000000000000AA"];
  const TEST_SITE_KEYS = ["1x00000000000000000000AA", "2x00000000000000000000AB", "3x00000000000000000000FF"];
  const FAKE_DEV = { PTC_BACKEND: "fake", NODE_ENV: "development", FORMS_GATE_SECRET: "g", IP_HASH_SALT: "s" };

  it("recognises Cloudflare's test keys and nothing else", () => {
    for (const key of [...TEST_SECRETS, ...TEST_SITE_KEYS]) expect(isTurnstileTestKey(key)).toBe(true);
    for (const key of ["0x4AAAAAAAnot-a-real-secret", "", "x", "4x0000000000000000000000000000000AA"]) expect(isTurnstileTestKey(key)).toBe(false);
  });

  it("refuses a test secret or site key with the real database", () => {
    for (const secret of TEST_SECRETS) {
      expect(readFormsConfig({ ...FULL, TURNSTILE_SECRET_KEY: secret })).toEqual({ ok: false, missing: [], refused: ["TURNSTILE_SECRET_KEY"] });
    }
    for (const site of TEST_SITE_KEYS) {
      expect(readFormsConfig({ ...FULL, NEXT_PUBLIC_TURNSTILE_SITE_KEY: site })).toEqual({
        ok: false,
        missing: [],
        refused: ["NEXT_PUBLIC_TURNSTILE_SITE_KEY"],
      });
    }
  });

  it("names missing and refused settings together", () => {
    expect(readFormsConfig({ ...FULL, IP_HASH_SALT: "", TURNSTILE_SECRET_KEY: TEST_SECRETS[0] })).toEqual({
      ok: false,
      missing: ["IP_HASH_SALT"],
      refused: ["TURNSTILE_SECRET_KEY"],
    });
  });

  it("refuses test keys on a Vercel production deploy, always", () => {
    expect(turnstileTestKeysAllowed({ VERCEL_ENV: "production" }, "fake")).toBe(false);
    expect(turnstileTestKeysAllowed({ VERCEL_ENV: "production", NODE_ENV: "production", [E2E_FAKE_FLAG]: "1" }, "fake")).toBe(false);
  });

  it("refuses test keys in a production build unless the browser-test flag is set", () => {
    expect(turnstileTestKeysAllowed({ NODE_ENV: "production" }, "fake")).toBe(false);
    expect(turnstileTestKeysAllowed({ NODE_ENV: "production", [E2E_FAKE_FLAG]: "1" }, "fake")).toBe(true);
    expect(turnstileTestKeysAllowed({ NODE_ENV: "production", [E2E_FAKE_FLAG]: "1" }, "supabase")).toBe(false);
  });

  it("allows test keys with the fake backend in development, tests and the browser tests", () => {
    const r = readFormsConfig({ ...FAKE_DEV, TURNSTILE_SECRET_KEY: TEST_SECRETS[0], NEXT_PUBLIC_TURNSTILE_SITE_KEY: TEST_SITE_KEYS[0] });
    expect(r.ok).toBe(true);
    const e2e = readFormsConfig({ ...FAKE_DEV, NODE_ENV: "production", [E2E_FAKE_FLAG]: "1", TURNSTILE_SECRET_KEY: TEST_SECRETS[1] });
    expect(e2e.ok).toBe(true);
  });

  it("accepts real-looking keys with the real database", () => {
    const r = readFormsConfig({ ...FULL, NEXT_PUBLIC_TURNSTILE_SITE_KEY: "0x4AAAAAAAnot-a-real-site-key" });
    expect(r.ok).toBe(true);
  });
});

describe("SITE_HOSTNAME (round 1, fix 4)", () => {
  it("is read when set and null otherwise", () => {
    const r = readFormsConfig({ ...FULL, SITE_HOSTNAME: " ptc.example.org " });
    expect(r.ok && r.config.siteHostname).toBe("ptc.example.org");
    const r2 = readFormsConfig(FULL);
    expect(r2.ok && r2.config.siteHostname).toBeNull();
  });
});
