import { describe, expect, it, vi } from "vitest";
import { toDoorError } from "./backend/supabase";
import { clientIp, hashIp } from "./ip";
import { contactAlert, guestAlert, RESEND_URL, resendTransport } from "./mail";
import { SITEVERIFY_URL, turnstileVerifier } from "./turnstile";

const headers = (h: Record<string, string>) => ({ get: (n: string) => h[n] ?? null });

describe("client IP and hash", () => {
  it("takes the first x-forwarded-for hop, then x-real-ip", () => {
    expect(clientIp(headers({ "x-forwarded-for": "203.0.113.7, 10.0.0.1", "x-real-ip": "198.51.100.1" }))).toBe("203.0.113.7");
    expect(clientIp(headers({ "x-real-ip": "198.51.100.1" }))).toBe("198.51.100.1");
    expect(clientIp(headers({}))).toBeNull();
  });

  it("hashes with HMAC-SHA256 as 64 hex characters", () => {
    const h = hashIp("203.0.113.7", "test-salt-not-real");
    expect(h).toMatch(/^[0-9a-f]{64}$/);
    expect(h).not.toBe(hashIp("203.0.113.7", "other-salt"));
    expect(h).not.toContain("203");
  });
});

describe("turnstile verifier", () => {
  it("posts secret, token and IP to siteverify", async () => {
    const fetchImpl = vi.fn(async () => Response.json({ success: true }));
    expect(await turnstileVerifier("secret", fetchImpl as unknown as typeof fetch)("tok", "203.0.113.7")).toBe(true);
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(SITEVERIFY_URL);
    const body = init.body as URLSearchParams;
    expect(body.get("secret")).toBe("secret");
    expect(body.get("response")).toBe("tok");
    expect(body.get("remoteip")).toBe("203.0.113.7");
  });

  it("fails on an empty token without a network call, and on success=false", async () => {
    const fetchImpl = vi.fn(async () => Response.json({ success: false }));
    const verify = turnstileVerifier("secret", fetchImpl as unknown as typeof fetch);
    expect(await verify("", null)).toBe(false);
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(await verify("tok", null)).toBe(false);
  });
});

describe("Resend transport", () => {
  it("posts JSON with the bearer key and throws on an error status", async () => {
    const fetchImpl = vi.fn(async () => new Response("{}", { status: 200 }));
    const t = resendTransport("re_test_not_real", fetchImpl as unknown as typeof fetch);
    await t.send({ from: "site@example.com", to: "vpm@example.com", subject: "s", text: "t" });
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(RESEND_URL);
    expect((init.headers as Record<string, string>).Authorization).toBe("Bearer re_test_not_real");
    expect(JSON.parse(init.body as string)).toEqual({ from: "site@example.com", to: ["vpm@example.com"], subject: "s", text: "t" });

    const failing = resendTransport("k", (async () => new Response("no", { status: 500 })) as unknown as typeof fetch);
    await expect(failing.send({ from: "a@example.com", to: "b@example.com", subject: "s", text: "t" })).rejects.toThrow(/500/);
  });
});

describe("alert emails", () => {
  const now = new Date("2026-12-02T06:00:00.000Z");
  const addresses = { from: "site@example.com", to: "vpm@example.com" };

  it("guest alert has name, phone, email, date and India time", () => {
    const m = guestAlert(
      { full_name: "Kavya Test", phone: "+91 90000 00001", email: null, visit_date: "2026-12-06", heard_from: "Google", consent: true },
      now,
      addresses,
    );
    expect(m.subject).toBe("New guest for Sunday, 6 December 2026");
    for (const s of ["Kavya Test", "+91 90000 00001", "Email: not given", "Sunday, 6 December 2026", "Google", "11:30 AM India time"]) {
      expect(m.text).toContain(s);
    }
  });

  it("contact alert has the message and never puts user text in the subject", () => {
    const m = contactAlert(
      { full_name: "Evil\r\nBcc: x@example.com", phone: null, email: "r@example.com", message: "Line 1\nLine 2", consent: true },
      now,
      addresses,
    );
    expect(m.subject).toBe("New message from the club website");
    expect(m.text).toContain("Name: Evil Bcc: x@example.com");
    expect(m.text).toContain("Line 1\nLine 2");
  });
});

describe("PostgREST error mapping", () => {
  it("keeps PT codes and the field in details", () => {
    const e = toDoorError({ code: "PT400", message: "invalid_input", details: "phone_or_email" });
    expect([e.code, e.reason, e.detail]).toEqual(["PT400", "invalid_input", "phone_or_email"]);
    expect(toDoorError({ code: "PT429", message: "rate_limited", details: null }).code).toBe("PT429");
  });

  it("hides everything else behind UNKNOWN", () => {
    const e = toDoorError({ code: "42501", message: "permission denied for table secret_stuff" });
    expect([e.code, e.reason]).toEqual(["UNKNOWN", "unexpected"]);
    expect(toDoorError(null).code).toBe("UNKNOWN");
  });
});

describe("isDoorError", () => {
  it("recognises a door error from another copy of the module by its shape", async () => {
    const { DoorError, isDoorError } = await import("./backend/types");
    const foreign = Object.assign(new Error("PT429 rate_limited"), { name: "DoorError", code: "PT429", reason: "rate_limited", detail: null });
    expect(isDoorError(foreign)).toBe(true);
    expect(isDoorError(new DoorError("PT400", "invalid_input", "phone"))).toBe(true);
    expect(isDoorError(new Error("boom"))).toBe(false);
    expect(isDoorError(null)).toBe(false);
  });
});
