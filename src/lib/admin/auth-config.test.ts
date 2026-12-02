import { describe, expect, it } from "vitest";
import { adminTurnstileSiteKey, readAdminAuthConfig, isAdminPublicPath, sessionCookieOptions } from "./auth-config";
import { fakeSession, fakeSessionUser, fakeSessionValue } from "./fake-auth";
import { FAKE_ADMIN } from "./fake-users";

const FAKE = { PTC_ADMIN_AUTH: "fake", PTC_BACKEND: "fake", FORMS_GATE_SECRET: "local-test" };

describe("readAdminAuthConfig", () => {
  it("uses Supabase Auth with the URL and anon key, never a service-role key", () => {
    expect(readAdminAuthConfig({ NEXT_PUBLIC_SUPABASE_URL: "https://x.supabase.co", NEXT_PUBLIC_SUPABASE_ANON_KEY: "anon" })).toEqual({
      kind: "supabase",
      url: "https://x.supabase.co",
      anonKey: "anon",
    });
  });

  it("is off when nothing is set", () => {
    expect(readAdminAuthConfig({})).toBeNull();
  });

  it("allows the fake sign-in locally with the fake backend", () => {
    expect(readAdminAuthConfig(FAKE)?.kind).toBe("fake");
  });

  it("refuses the fake sign-in in production, exactly like the fake backend", () => {
    expect(() => readAdminAuthConfig({ ...FAKE, VERCEL_ENV: "production" })).toThrow(/not allowed/);
    expect(() => readAdminAuthConfig({ ...FAKE, NODE_ENV: "production" })).toThrow(/not allowed/);
    expect(() => readAdminAuthConfig({ ...FAKE, NODE_ENV: "production", PTC_E2E_ALLOW_FAKE_BACKEND: "1", VERCEL_ENV: "production" })).toThrow();
    // only the browser tests' build may use it
    expect(readAdminAuthConfig({ ...FAKE, NODE_ENV: "production", PTC_E2E_ALLOW_FAKE_BACKEND: "1" })?.kind).toBe("fake");
  });

  it("refuses the fake sign-in with the real backend and unknown values", () => {
    expect(() => readAdminAuthConfig({ PTC_ADMIN_AUTH: "fake", FORMS_GATE_SECRET: "x" })).toThrow(/PTC_BACKEND=fake/);
    expect(() => readAdminAuthConfig({ PTC_ADMIN_AUTH: "yes" })).toThrow();
  });

  it("never pairs the real sign-in with the fake store", () => {
    expect(readAdminAuthConfig({ PTC_BACKEND: "fake", NEXT_PUBLIC_SUPABASE_URL: "https://x.supabase.co", NEXT_PUBLIC_SUPABASE_ANON_KEY: "a" })).toBeNull();
  });
});

describe("fake sessions", () => {
  it("accept only a cookie signed with the key", () => {
    const value = fakeSessionValue("k1", FAKE_ADMIN.id, "password", new Date("2026-12-02T05:00:00Z"));
    expect(fakeSessionUser("k1", value)?.email).toBe(FAKE_ADMIN.email);
    expect(fakeSessionUser("k2", value)).toBeNull();
    expect(fakeSessionUser("k1", `${FAKE_ADMIN.id}.deadbeef`)).toBeNull();
    expect(fakeSessionUser("k1", undefined)).toBeNull();
  });

  it("carry how and when the person signed in (amr), and that cannot be changed", () => {
    const at = new Date("2026-12-02T05:00:00Z");
    const value = fakeSessionValue("k1", FAKE_ADMIN.id, "password", at);
    expect(fakeSession("k1", value)?.amr).toEqual([{ method: "password", timestamp: at.getTime() / 1000 }]);
    expect(fakeSession("k1", value.replace(".password.", ".recovery."))).toBeNull();
    const recovery = fakeSessionValue("k1", FAKE_ADMIN.id, "recovery", at);
    expect(fakeSession("k1", recovery)?.amr[0].method).toBe("recovery");
  });
});

describe("sessionCookieOptions and adminTurnstileSiteKey", () => {
  it("session cookies are httpOnly, SameSite lax, path /, and Secure only in production", () => {
    expect(sessionCookieOptions({ NODE_ENV: "development" })).toEqual({ httpOnly: true, secure: false, sameSite: "lax", path: "/" });
    expect(sessionCookieOptions({ NODE_ENV: "production" })).toEqual({ httpOnly: true, secure: true, sameSite: "lax", path: "/" });
  });

  it("uses the public site key, but never a Cloudflare test key with the real database", () => {
    expect(adminTurnstileSiteKey({ NEXT_PUBLIC_TURNSTILE_SITE_KEY: "0x4AAAAAAAreal" })).toBe("0x4AAAAAAAreal");
    expect(adminTurnstileSiteKey({ NEXT_PUBLIC_TURNSTILE_SITE_KEY: "1x00000000000000000000AA" })).toBeNull();
    expect(adminTurnstileSiteKey({ PTC_BACKEND: "fake", NEXT_PUBLIC_TURNSTILE_SITE_KEY: "1x00000000000000000000AA" })).toBe("1x00000000000000000000AA");
    expect(adminTurnstileSiteKey({})).toBeNull();
  });
});

describe("isAdminPublicPath", () => {
  it("lets only the sign-in pages through while signed out", () => {
    expect(isAdminPublicPath("/admin/login")).toBe(true);
    expect(isAdminPublicPath("/admin/reset")).toBe(true);
    expect(isAdminPublicPath("/admin")).toBe(false);
    expect(isAdminPublicPath("/admin/loginx")).toBe(false);
    expect(isAdminPublicPath("/admin/meetings")).toBe(false);
  });
});
