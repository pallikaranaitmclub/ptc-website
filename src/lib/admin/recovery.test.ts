import { describe, expect, it } from "vitest";
import { hasPasswordSignIn, recoveryCookieKey, recoveryCookieValid, recoveryCookieValue, RECOVERY_MAX_AGE_SECONDS } from "./recovery";

/** Which sessions may use the admin pages, and the signed reset-link cookie (review fixes 1 and 2). */

const KEY = "ptc-admin-recovery:test-gate-secret-not-real";
const USER = "a0000000-0000-4000-8000-000000000001";
const OTHER = "a0000000-0000-4000-8000-000000000002";
const NOW = Date.parse("2026-12-14T05:00:00Z");

describe("hasPasswordSignIn: only a password sign-in may use the admin pages", () => {
  it("accepts an amr with method password", () => {
    expect(hasPasswordSignIn({ amr: [{ method: "password", timestamp: 1 }] })).toBe(true);
    expect(hasPasswordSignIn({ amr: [{ method: "otp", timestamp: 1 }, { method: "password", timestamp: 2 }] })).toBe(true);
  });

  it("refuses a member's email code (otp), a reset link (recovery), no amr or junk", () => {
    expect(hasPasswordSignIn({ amr: [{ method: "otp", timestamp: 1 }] })).toBe(false);
    expect(hasPasswordSignIn({ amr: [{ method: "recovery", timestamp: 1 }] })).toBe(false);
    expect(hasPasswordSignIn({ amr: [] })).toBe(false);
    expect(hasPasswordSignIn({})).toBe(false);
    expect(hasPasswordSignIn(null)).toBe(false);
    expect(hasPasswordSignIn({ amr: "password" })).toBe(false);
    expect(hasPasswordSignIn({ amr: ["password"] })).toBe(false);
  });
});

describe("the reset-link cookie", () => {
  it("is signed with a key made from FORMS_GATE_SECRET, and there is no key without it", () => {
    expect(recoveryCookieKey({ FORMS_GATE_SECRET: " test-gate-secret-not-real " })).toBe(KEY);
    expect(recoveryCookieKey({ FORMS_GATE_SECRET: "" })).toBeNull();
    expect(recoveryCookieKey({})).toBeNull();
  });

  it("is valid for the same user for 15 minutes", () => {
    const v = recoveryCookieValue(KEY, USER, NOW);
    expect(recoveryCookieValid(KEY, v, USER, NOW)).toBe(true);
    expect(recoveryCookieValid(KEY, v, USER, NOW + (RECOVERY_MAX_AGE_SECONDS - 1) * 1000)).toBe(true);
    expect(recoveryCookieValid(KEY, v, USER, NOW + (RECOVERY_MAX_AGE_SECONDS + 1) * 1000)).toBe(false);
  });

  it("is refused for another user, with another key, when changed, or missing", () => {
    const v = recoveryCookieValue(KEY, USER, NOW);
    expect(recoveryCookieValid(KEY, v, OTHER, NOW)).toBe(false);
    expect(recoveryCookieValid("ptc-admin-recovery:other", v, USER, NOW)).toBe(false);
    const [id, exp, sig] = v.split(".");
    expect(recoveryCookieValid(KEY, `${id}.${Number(exp) + 3600}.${sig}`, USER, NOW)).toBe(false);
    expect(recoveryCookieValid(KEY, `${OTHER}.${exp}.${sig}`, OTHER, NOW)).toBe(false);
    expect(recoveryCookieValid(KEY, undefined, USER, NOW)).toBe(false);
    expect(recoveryCookieValid(KEY, "", USER, NOW)).toBe(false);
    expect(recoveryCookieValid(KEY, "a.b", USER, NOW)).toBe(false);
  });
});
