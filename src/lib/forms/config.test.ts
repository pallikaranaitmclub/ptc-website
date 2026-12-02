import { describe, expect, it } from "vitest";
import { E2E_FAKE_FLAG, readFormsConfig, selectBackendKind } from "./config";

const FULL = {
  FORMS_GATE_SECRET: "test-gate-secret-not-real",
  IP_HASH_SALT: "test-salt-not-real",
  TURNSTILE_SECRET_KEY: "1x0000000000000000000000000000000AA",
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
