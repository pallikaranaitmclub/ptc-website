import { describe, expect, it } from "vitest";
import { FakeFormsBackend, FakeStore } from "@/lib/forms/backend/fake";
import { DoorError, type DoorsBackend, type SiteVisitArgs } from "@/lib/forms/backend/types";
import type { FormsConfig } from "@/lib/forms/config";
import type { FormsRuntime } from "@/lib/forms/pipeline";
import { deviceFromWidth, isBot, isPrefetch, isTrackedPath, optedOut, sourceGroup } from "./classify";
import { conversionTracker, handleVisit, type VisitDeps } from "./record";
import { ipCode, visitorCode } from "./visitor-code";

const GATE = "test-gate-secret-not-real";
const SALT = "test-salt-not-real";
const IP = "203.0.113.7";
const UA = "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36";
// 11:00 AM India time on 2 Dec 2026
const NOW = new Date("2026-12-02T05:30:00.000Z");

const config: FormsConfig = {
  backend: "fake",
  gateSecret: GATE,
  ipHashSalt: SALT,
  turnstileSecret: "1x0000000000000000000000000000000AA",
  supabase: null,
  mail: null,
  alertTo: null,
  alertFrom: null,
  fakeStoreFile: null,
  siteHostname: "pallikaranaitoastmasters.org",
};

function headers(over: Record<string, string | null> = {}): Headers {
  const h = new Headers({ "user-agent": UA, "x-real-ip": IP, host: "pallikaranaitoastmasters.org" });
  for (const [k, v] of Object.entries(over)) {
    if (v === null) h.delete(k);
    else h.set(k, v);
  }
  return h;
}

function setup(over: { now?: Date; backend?: DoorsBackend; env?: Record<string, string> } = {}) {
  const store = new FakeStore();
  let now = over.now ?? NOW;
  const backend = over.backend ?? new FakeFormsBackend({ store, gateSecret: GATE, now: () => now });
  const runtime: FormsRuntime<DoorsBackend> = { ok: true, config, backend, mail: null, verifyTurnstile: async () => true };
  const logs: string[] = [];
  const deps = (): VisitDeps => ({
    runtime,
    env: { VERCEL: "1", ...over.env },
    now,
    log: (_l, event, fields) => logs.push(JSON.stringify({ event, ...fields })),
  });
  return {
    store,
    logs,
    deps,
    setNow: (d: Date) => {
      now = d;
    },
    visits: () => store.state.site_visits,
  };
}

const body = (over: Record<string, unknown> = {}) => JSON.stringify({ p: "/visit", r: "", w: 390, l: 1, ...over });

describe("visitor code (AC5)", () => {
  it("is 32 hex characters, the same all day for one visitor, different the next India day", () => {
    const a = visitorCode(IP, UA, SALT, new Date("2026-12-02T00:00:00Z"));
    const b = visitorCode(IP, UA, SALT, new Date("2026-12-02T18:29:00Z")); // 23:59 India time
    const c = visitorCode(IP, UA, SALT, new Date("2026-12-02T18:31:00Z")); // 00:01 India time, 3 Dec
    expect(a).toMatch(/^[0-9a-f]{32}$/);
    expect(b).toBe(a);
    expect(c).not.toBe(a);
  });

  it("differs by IP, by browser and by salt, and contains neither the IP nor the user agent", () => {
    const a = visitorCode(IP, UA, SALT, NOW);
    expect(visitorCode("203.0.113.8", UA, SALT, NOW)).not.toBe(a);
    expect(visitorCode(IP, `${UA} x`, SALT, NOW)).not.toBe(a);
    expect(visitorCode(IP, UA, "other-salt", NOW)).not.toBe(a);
    expect(a).not.toContain("203");
  });

  it("refuses an empty salt", () => {
    expect(() => visitorCode(IP, UA, "", NOW)).toThrow();
  });

  it("the IP code is 32 hex characters, the same whatever the browser, new each India day, never the IP", () => {
    const a = ipCode(IP, SALT, NOW);
    expect(a).toMatch(/^[0-9a-f]{32}$/);
    expect(ipCode(IP, SALT, new Date("2026-12-02T18:29:00Z"))).toBe(a);
    expect(ipCode(IP, SALT, new Date("2026-12-02T18:31:00Z"))).not.toBe(a);
    expect(ipCode("203.0.113.8", SALT, NOW)).not.toBe(a);
    expect(a).not.toBe(visitorCode(IP, UA, SALT, NOW));
    expect(a).not.toContain("203");
    expect(() => ipCode(IP, "", NOW)).toThrow();
  });
});

describe("classify", () => {
  it.each([
    ["Googlebot/2.1 (+http://www.google.com/bot.html)", true],
    ["Mozilla/5.0 (compatible; bingbot/2.0)", true],
    ["facebookexternalhit/1.1", true],
    ["WhatsApp/2.23.20.0 A", true],
    ["Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/131.0 Safari/537.36", true],
    ["Mozilla/5.0 (Linux; Android 11; moto g power (2022)) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36 Chrome-Lighthouse", true],
    ["curl/8.5.0", true],
    ["", true],
    [UA, false],
    ["Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1", false],
  ])("isBot(%s) = %s", (ua, bot) => {
    expect(isBot(ua)).toBe(bot);
  });

  it("DNT: 1 and Sec-GPC: 1 opt out", () => {
    expect(optedOut(headers({ dnt: "1" }))).toBe(true);
    expect(optedOut(headers({ "sec-gpc": "1" }))).toBe(true);
    expect(optedOut(headers({ dnt: "0" }))).toBe(false);
    expect(optedOut(headers())).toBe(false);
  });

  it("prefetch and prerender requests are recognised", () => {
    expect(isPrefetch(headers({ "sec-purpose": "prefetch" }))).toBe(true);
    expect(isPrefetch(headers({ "sec-purpose": "prefetch;prerender" }))).toBe(true);
    expect(isPrefetch(headers({ purpose: "prefetch" }))).toBe(true);
    expect(isPrefetch(headers({ "next-router-prefetch": "1" }))).toBe(true);
    expect(isPrefetch(headers())).toBe(false);
  });

  it("admin pages and anything that is not a path are not tracked", () => {
    expect(isTrackedPath("/")).toBe(true);
    expect(isTrackedPath("/visit")).toBe(true);
    expect(isTrackedPath("/administrators")).toBe(true);
    expect(isTrackedPath("/admin")).toBe(false);
    expect(isTrackedPath("/admin/visitors")).toBe(false);
    expect(isTrackedPath("/ADMIN/x")).toBe(false);
    expect(isTrackedPath("//evil.test")).toBe(false);
    expect(isTrackedPath("https://evil.test/")).toBe(false);
  });

  it("the email pages are never tracked: a stop link carries the member's token in its path", () => {
    const token = "a".repeat(64);
    expect(isTrackedPath(`/emails/stop/${token}`)).toBe(false);
    expect(isTrackedPath("/emails")).toBe(false);
    expect(isTrackedPath("/EMAILS/stop/x")).toBe(false);
    expect(isTrackedPath("/emailsx")).toBe(true);
  });

  it("the meeting rooms are never tracked: the room code is in the path", () => {
    expect(isTrackedPath("/m/0123456789abcdef")).toBe(false);
    expect(isTrackedPath("/m")).toBe(false);
    expect(isTrackedPath("/meetings/106")).toBe(true);
  });

  it("the meeting-day screens are never tracked, like the rooms", () => {
    expect(isTrackedPath("/members/meeting/106/timer")).toBe(false);
    expect(isTrackedPath("/members/meeting/106/ah-counter")).toBe(false);
    expect(isTrackedPath("/members/meeting")).toBe(false);
    expect(isTrackedPath("/members/meetingx")).toBe(true);
  });

  it("device comes from the screen width", () => {
    expect(deviceFromWidth(375)).toBe("phone");
    expect(deviceFromWidth(767)).toBe("phone");
    expect(deviceFromWidth(768)).toBe("tablet");
    expect(deviceFromWidth(1023)).toBe("tablet");
    expect(deviceFromWidth(1440)).toBe("desktop");
    expect(deviceFromWidth(0)).toBeNull();
    expect(deviceFromWidth("390")).toBeNull();
    expect(deviceFromWidth(Number.NaN)).toBeNull();
  });

  it("source group: utm_source wins, then the referrer host, then direct for a landing", () => {
    expect(sourceGroup({ utmSource: "whatsapp", referrerHost: "google.com", landing: true })).toBe("whatsapp");
    expect(sourceGroup({ utmSource: "wa", referrerHost: null, landing: true })).toBe("whatsapp");
    expect(sourceGroup({ utmSource: "poster", referrerHost: null, landing: true })).toBe("other");
    expect(sourceGroup({ utmSource: null, referrerHost: "www.google.co.in", landing: true })).toBe("google");
    expect(sourceGroup({ utmSource: null, referrerHost: "l.instagram.com", landing: true })).toBe("instagram");
    expect(sourceGroup({ utmSource: null, referrerHost: "lm.facebook.com", landing: true })).toBe("facebook");
    expect(sourceGroup({ utmSource: null, referrerHost: "lnkd.in", landing: true })).toBe("linkedin");
    expect(sourceGroup({ utmSource: null, referrerHost: "web.whatsapp.com", landing: true })).toBe("whatsapp");
    expect(sourceGroup({ utmSource: null, referrerHost: "duckduckgo.com", landing: true })).toBe("other");
    expect(sourceGroup({ utmSource: null, referrerHost: null, landing: true })).toBe("direct");
    expect(sourceGroup({ utmSource: null, referrerHost: null, landing: false })).toBeNull();
  });
});

describe("the visit handler", () => {
  it("records one row for a public page view, with no IP or user agent anywhere in it (AC1, AC3)", async () => {
    const s = setup();
    const out = await handleVisit(headers({ "x-vercel-ip-country": "IN" }), body({ r: "www.google.com", s: "Google", m: "CPC", c: "Dec-Poster" }), s.deps());
    expect(out).toBe("recorded");
    expect(s.visits()).toHaveLength(1);
    const row = s.visits()[0];
    expect(row).toMatchObject({
      kind: "view",
      path: "/visit",
      referrer_host: "www.google.com",
      source: "google",
      utm_source: "google",
      utm_medium: "cpc",
      utm_campaign: "dec-poster",
      device: "phone",
      country: "IN",
    });
    expect(row.visitor_code).toBe(visitorCode(IP, UA, SALT, NOW));
    const stored = JSON.stringify(s.store.state);
    expect(stored).not.toContain(IP);
    expect(stored).not.toContain("Android 14");
    expect(Object.keys(row).sort()).toEqual(
      ["country", "device", "kind", "occurred_at", "path", "referrer_host", "source", "utm_campaign", "utm_medium", "utm_source", "visitor_code"].sort(),
    );
  });

  it("writes nothing for /admin pages (AC1)", async () => {
    const s = setup();
    expect(await handleVisit(headers(), body({ p: "/admin" }), s.deps())).toBe("skipped:path");
    expect(await handleVisit(headers(), body({ p: "/admin/visitors" }), s.deps())).toBe("skipped:path");
    expect(s.visits()).toHaveLength(0);
  });

  it("writes nothing for a stop link, so its token never reaches site_visits", async () => {
    const s = setup();
    expect(await handleVisit(headers(), body({ p: `/emails/stop/${"b".repeat(64)}` }), s.deps())).toBe("skipped:path");
    expect(s.visits()).toHaveLength(0);
  });

  it("writes nothing for a bot, a DNT or GPC browser, or a prefetch (AC2)", async () => {
    const s = setup();
    expect(await handleVisit(headers({ "user-agent": "Googlebot/2.1" }), body(), s.deps())).toBe("skipped:bot");
    expect(await handleVisit(headers({ "user-agent": null }), body(), s.deps())).toBe("skipped:bot");
    expect(await handleVisit(headers({ dnt: "1" }), body(), s.deps())).toBe("skipped:opted_out");
    expect(await handleVisit(headers({ "sec-gpc": "1" }), body(), s.deps())).toBe("skipped:opted_out");
    expect(await handleVisit(headers({ "sec-purpose": "prefetch" }), body(), s.deps())).toBe("skipped:prefetch");
    expect(s.visits()).toHaveLength(0);
  });

  it("keeps the path only, drops our own host as a referrer, and caps and cleans utm values", async () => {
    const s = setup();
    await handleVisit(headers(), body({ p: "/meetings/101?x=1#top", r: "pallikaranaitoastmasters.org", c: `  ${"c".repeat(150)}\u0007 ` }), s.deps());
    await handleVisit(headers(), body({ p: "/faq", r: "www.pallikaranaitoastmasters.org", l: 0 }), s.deps());
    const [a, b] = s.visits();
    expect(a.path).toBe("/meetings/101");
    expect(a.referrer_host).toBeNull();
    expect(a.source).toBe("other"); // a campaign link without utm_source
    expect(a.utm_campaign).toBe("c".repeat(100));
    expect(b.referrer_host).toBeNull();
    expect(b.source).toBeNull(); // a click inside the site
  });

  it("a referrer that is not a host, a bad width and a bad country are dropped, not stored", async () => {
    const s = setup();
    await handleVisit(headers({ "x-vercel-ip-country": "India" }), body({ r: "https://google.com/search?q=x", w: "wide" }), s.deps());
    expect(s.visits()[0]).toMatchObject({ referrer_host: null, device: null, country: null, source: "direct" });
  });

  it("reads the country header only on Vercel, where Vercel sets it", async () => {
    const s = setup({ env: { VERCEL: "" } });
    await handleVisit(headers({ "x-vercel-ip-country": "IN" }), body(), s.deps());
    expect(s.visits()[0].country).toBeNull();
  });

  it("ignores a body that is not a page view", async () => {
    const s = setup();
    expect(await handleVisit(headers(), "not json", s.deps())).toBe("skipped:body");
    expect(await handleVisit(headers(), JSON.stringify({ p: 5 }), s.deps())).toBe("skipped:body");
    expect(await handleVisit(headers(), `{"p":"/","x":"${"a".repeat(5000)}"}`, s.deps())).toBe("skipped:body");
    expect(s.visits()).toHaveLength(0);
  });

  it("same visitor, same day, 5 pages = 1 code; the next day a different code (AC5)", async () => {
    const s = setup();
    for (const p of ["/", "/visit", "/faq", "/meetings", "/contact"]) await handleVisit(headers(), body({ p }), s.deps());
    s.setNow(new Date("2026-12-03T05:30:00.000Z"));
    await handleVisit(headers(), body(), s.deps());
    const codes = s.visits().map((v) => v.visitor_code);
    expect(new Set(codes.slice(0, 5)).size).toBe(1);
    expect(codes[5]).not.toBe(codes[0]);
  });

  it("stops at 120 views an hour per visitor and never throws (rate limit in the door)", async () => {
    const s = setup();
    for (let i = 0; i < 120; i++) await handleVisit(headers(), body(), s.deps());
    expect(await handleVisit(headers(), body(), s.deps())).toBe("skipped:rate_limited");
    expect(s.visits()).toHaveLength(120);
  });

  it("one IP rotating user agents stops at 600 views an hour (per-IP limit in the door)", async () => {
    const s = setup();
    for (let i = 0; i < 600; i++) {
      expect(await handleVisit(headers({ "user-agent": `${UA} r${i % 7}-${Math.floor(i / 7)}` }), body(), s.deps())).toBe("recorded");
    }
    expect(await handleVisit(headers({ "user-agent": `${UA} fresh` }), body(), s.deps())).toBe("skipped:rate_limited");
    expect(await handleVisit(headers({ "user-agent": `${UA} fresh`, "x-real-ip": "203.0.113.8" }), body(), s.deps())).toBe("recorded");
    expect(s.visits()).toHaveLength(601);
    // The IP itself is never stored: only its daily code, in the rate-limit table.
    expect(JSON.stringify(s.store.state)).not.toContain(IP);
  });

  it("passes the daily IP code with a page view, and none with a conversion", async () => {
    const calls: SiteVisitArgs[] = [];
    const backend = { recordSiteVisit: async (a: SiteVisitArgs) => (calls.push(a), true) } as unknown as DoorsBackend;
    const s = setup({ backend });
    await handleVisit(headers(), body(), s.deps());
    await conversionTracker(headers(), s.deps())!("contact");
    expect(calls[0].p_ip_code).toBe(ipCode(IP, SALT, NOW));
    expect(calls[1].p_ip_code).toBeNull();
  });

  it("a beacon from another site is ignored: Sec-Fetch-Site present and not same-origin (nothing stored)", async () => {
    const s = setup();
    expect(await handleVisit(headers({ "sec-fetch-site": "cross-site" }), body(), s.deps())).toBe("skipped:cross_site");
    expect(await handleVisit(headers({ "sec-fetch-site": "same-site" }), body(), s.deps())).toBe("skipped:cross_site");
    expect(await handleVisit(headers({ "sec-fetch-site": "none" }), body(), s.deps())).toBe("skipped:cross_site");
    expect(s.visits()).toHaveLength(0);
    expect(await handleVisit(headers({ "sec-fetch-site": "same-origin" }), body(), s.deps())).toBe("recorded");
    expect(await handleVisit(headers({ "sec-fetch-site": null }), body(), s.deps())).toBe("recorded");
    expect(s.visits()).toHaveLength(2);
  });

  it("a failing database never throws out of the handler", async () => {
    const failing = {
      recordSiteVisit: async () => {
        throw new DoorError("UNKNOWN", "timeout");
      },
    } as unknown as DoorsBackend;
    const s = setup({ backend: failing });
    await expect(handleVisit(headers(), body(), s.deps())).resolves.toBe("skipped:failed");
    expect(s.logs.join()).toContain("visit_failed");
  });

  it("does nothing when the forms are not configured", async () => {
    const s = setup();
    const deps = { ...s.deps(), runtime: { ok: false as const, missing: ["IP_HASH_SALT"] } };
    expect(await handleVisit(headers(), body(), deps)).toBe("skipped:not_configured");
  });
});

describe("conversion tracker (AC6)", () => {
  it("logs a conversion with the same day's visitor code as the page views", async () => {
    const s = setup();
    await handleVisit(headers(), body(), s.deps());
    const track = conversionTracker(headers(), s.deps());
    expect(track).not.toBeNull();
    await track!("guest_registration");
    const [view, conv] = s.visits();
    expect(conv).toMatchObject({ kind: "guest_registration", path: null, source: null, device: null, country: null });
    expect(conv.visitor_code).toBe(view.visitor_code);
  });

  it("is off for a DNT or GPC browser and for a bot", () => {
    const s = setup();
    expect(conversionTracker(headers({ dnt: "1" }), s.deps())).toBeNull();
    expect(conversionTracker(headers({ "sec-gpc": "1" }), s.deps())).toBeNull();
    expect(conversionTracker(headers({ "user-agent": "curl/8" }), s.deps())).toBeNull();
  });

  it("passes the door's arguments with the gate secret", async () => {
    const calls: SiteVisitArgs[] = [];
    const backend = { recordSiteVisit: async (a: SiteVisitArgs) => (calls.push(a), true) } as unknown as DoorsBackend;
    const s = setup({ backend });
    await conversionTracker(headers(), s.deps())!("rsvp");
    expect(calls[0]).toMatchObject({ p_gate_secret: GATE, p_kind: "rsvp", p_path: null });
  });
});
