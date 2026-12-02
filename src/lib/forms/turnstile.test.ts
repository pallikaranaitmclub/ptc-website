import { describe, expect, it, vi } from "vitest";
import { turnstileVerifier } from "./turnstile";

const REAL_SECRET = "0x4AAAAAAAnot-a-real-secret";
const TEST_SECRET = "1x0000000000000000000000000000000AA";

const respond = (body: Record<string, unknown>) => vi.fn(async () => Response.json(body)) as unknown as typeof fetch;

describe("turnstile action and hostname (round 1, fix 4)", () => {
  it("passes only when siteverify returns the form's own action", async () => {
    const ok = turnstileVerifier(REAL_SECRET, respond({ success: true, action: "visit", hostname: "ptc.example.org" }));
    expect(await ok("tok", "203.0.113.7", "visit")).toBe(true);
    expect(await ok("tok", "203.0.113.7", "contact")).toBe(false);
  });

  it("fails when the action is missing for a real key", async () => {
    const verify = turnstileVerifier(REAL_SECRET, respond({ success: true, hostname: "ptc.example.org" }));
    expect(await verify("tok", null, "rsvp")).toBe(false);
  });

  it("checks the hostname only when SITE_HOSTNAME is set", async () => {
    const fetchImpl = respond({ success: true, action: "guestbook", hostname: "evil.example.net" });
    expect(await turnstileVerifier(REAL_SECRET, fetchImpl)("tok", null, "guestbook")).toBe(true);
    expect(await turnstileVerifier(REAL_SECRET, fetchImpl, { hostname: "ptc.example.org" })("tok", null, "guestbook")).toBe(false);
    const good = respond({ success: true, action: "guestbook", hostname: "ptc.example.org" });
    expect(await turnstileVerifier(REAL_SECRET, good, { hostname: "ptc.example.org" })("tok", null, "guestbook")).toBe(true);
  });

  it("accepts Cloudflare's test-key reply, which has no action, only with a test secret", async () => {
    const body = { success: true, hostname: "example.com", metadata: { result_with_testing_key: true } };
    expect(await turnstileVerifier(TEST_SECRET, respond(body))("tok", null, "visit")).toBe(true);
    expect(await turnstileVerifier(REAL_SECRET, respond(body))("tok", null, "visit")).toBe(false);
    // A test secret still fails when Cloudflare names a different action.
    expect(await turnstileVerifier(TEST_SECRET, respond({ ...body, action: "contact" }))("tok", null, "visit")).toBe(false);
  });
});
