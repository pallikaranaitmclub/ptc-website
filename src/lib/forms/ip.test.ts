import { describe, expect, it } from "vitest";
import { clientIp, LOCAL_DEV_IP, requestIp, trustedIpHeaders } from "./ip";

const headers = (h: Record<string, string>) => {
  const lower = Object.fromEntries(Object.entries(h).map(([k, v]) => [k.toLowerCase(), v]));
  return { get: (n: string) => lower[n.toLowerCase()] ?? null };
};

const VERCEL = { VERCEL: "1" };

describe("trusted client IP (round 1, fix 2)", () => {
  it("on Vercel reads x-vercel-forwarded-for and ignores a spoofed x-forwarded-for", () => {
    const h = headers({ "x-forwarded-for": "198.51.100.66, 10.0.0.1", "x-vercel-forwarded-for": "203.0.113.7" });
    expect(clientIp(h, VERCEL)).toBe("203.0.113.7");
  });

  it("on Vercel falls back to x-real-ip, never to x-forwarded-for", () => {
    expect(clientIp(headers({ "x-forwarded-for": "198.51.100.66", "x-real-ip": "203.0.113.8" }), VERCEL)).toBe("203.0.113.8");
    expect(clientIp(headers({ "x-forwarded-for": "198.51.100.66" }), VERCEL)).toBeNull();
  });

  it("TRUSTED_IP_HEADER names the one header to trust on other hosts", () => {
    const env = { TRUSTED_IP_HEADER: "CF-Connecting-IP" };
    expect(trustedIpHeaders(env)).toEqual(["cf-connecting-ip"]);
    const h = headers({ "cf-connecting-ip": "2001:db8::7", "x-forwarded-for": "198.51.100.66", "x-vercel-forwarded-for": "198.51.100.67" });
    expect(clientIp(h, env)).toBe("2001:db8::7");
    expect(clientIp(headers({ "x-forwarded-for": "198.51.100.66" }), env)).toBeNull();
    // The override wins on Vercel too.
    expect(clientIp(h, { ...env, ...VERCEL })).toBe("2001:db8::7");
  });

  it("trusts nothing when no trusted header is configured", () => {
    expect(trustedIpHeaders({})).toEqual([]);
    const h = headers({ "x-forwarded-for": "198.51.100.66", "x-real-ip": "198.51.100.67", "x-vercel-forwarded-for": "198.51.100.68" });
    expect(clientIp(h, {})).toBeNull();
  });

  it("refuses a value that is not an IP address, and takes the hop the trusted proxy added from a list", () => {
    expect(clientIp(headers({ "x-vercel-forwarded-for": "unknown" }), VERCEL)).toBeNull();
    expect(clientIp(headers({ "x-vercel-forwarded-for": "" }), VERCEL)).toBeNull();
    expect(clientIp(headers({ "x-vercel-forwarded-for": "198.51.100.66, 203.0.113.7" }), VERCEL)).toBe("203.0.113.7");
  });

  it("with the real database and no trusted IP, refuses (fail closed)", () => {
    expect(requestIp(headers({ "x-forwarded-for": "198.51.100.66" }), {}, "supabase")).toEqual({ ok: false, reason: "no_trusted_ip_header" });
    expect(requestIp(headers({}), VERCEL, "supabase")).toEqual({ ok: false, reason: "trusted_ip_missing" });
    expect(requestIp(headers({ "x-vercel-forwarded-for": "203.0.113.7" }), VERCEL, "supabase")).toEqual({ ok: true, ip: "203.0.113.7" });
  });

  it("with the fake backend, a missing IP becomes one fixed local value", () => {
    expect(requestIp(headers({ "x-forwarded-for": "198.51.100.66" }), { NODE_ENV: "development" }, "fake")).toEqual({ ok: true, ip: LOCAL_DEV_IP });
    expect(requestIp(headers({ "x-test-ip": "2001:db8::9" }), { TRUSTED_IP_HEADER: "x-test-ip" }, "fake")).toEqual({ ok: true, ip: "2001:db8::9" });
  });
});
