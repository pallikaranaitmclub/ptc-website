import { describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import NotFound from "@/app/not-found";
import { NOT_FOUND_MARKER, VISIT_ENDPOINT, buildVisitPayload, sendVisit, type PageFacts } from "./beacon";

const page = (over: Partial<PageFacts> = {}): PageFacts => ({
  pathname: "/visit",
  search: "",
  referrer: "",
  ownHost: "pallikaranaitoastmasters.org",
  screenWidth: 390,
  doNotTrack: null,
  globalPrivacyControl: undefined,
  prerendering: false,
  landing: true,
  notFound: false,
  ...over,
});

describe("buildVisitPayload", () => {
  it("sends the path, the referrer host only, utm values, the screen width and whether this is the landing page", () => {
    expect(
      buildVisitPayload(page({ search: "?utm_source=whatsapp&utm_medium=social&utm_campaign=dec&email=x@y.test", referrer: "https://www.google.com/search?q=toastmasters" })),
    ).toEqual({ p: "/visit", r: "www.google.com", s: "whatsapp", m: "social", c: "dec", w: 390, l: 1 });
  });

  it("drops our own host and any referrer on a click inside the site", () => {
    expect(buildVisitPayload(page({ referrer: "https://pallikaranaitoastmasters.org/faq" }))?.r).toBe("");
    expect(buildVisitPayload(page({ referrer: "https://www.google.com/", landing: false }))).toMatchObject({ r: "", l: 0 });
  });

  it("is null for admin pages, Do Not Track, Global Privacy Control and a prerendered page (AC1, AC2)", () => {
    expect(buildVisitPayload(page({ pathname: "/admin" }))).toBeNull();
    expect(buildVisitPayload(page({ pathname: "/admin/visitors" }))).toBeNull();
    expect(buildVisitPayload(page({ doNotTrack: "1" }))).toBeNull();
    expect(buildVisitPayload(page({ globalPrivacyControl: true }))).toBeNull();
    expect(buildVisitPayload(page({ prerendering: true }))).toBeNull();
  });

  it("is null for the email pages: a stop link's path holds the member's token", () => {
    expect(buildVisitPayload(page({ pathname: `/emails/stop/${"c".repeat(64)}` }))).toBeNull();
    expect(buildVisitPayload(page({ pathname: "/Emails/stop/x" }))).toBeNull();
    expect(buildVisitPayload(page({ pathname: "/emailsx" }))).not.toBeNull();
  });

  it("is null when the page shown is the site's not-found page, so 404s and scanner probes are not top pages", () => {
    expect(buildVisitPayload(page({ pathname: "/wp-login.php", notFound: true }))).toBeNull();
    expect(buildVisitPayload(page({ pathname: "/meetings/99999", notFound: true }))).toBeNull();
  });

  it("the not-found page carries the marker the beacon looks for (also used by the meeting not-found rewrite)", () => {
    expect(NOT_FOUND_MARKER).toMatch(/^data-[a-z-]+$/);
    expect(renderToStaticMarkup(createElement(NotFound))).toContain(`${NOT_FOUND_MARKER}=""`);
  });

  it("a referrer that is not a URL is left out", () => {
    expect(buildVisitPayload(page({ referrer: "not a url" }))?.r).toBe("");
  });
});

describe("sendVisit never breaks the page (AC9)", () => {
  const payload = { p: "/", r: "", w: 390, l: 1 as const };

  it("uses sendBeacon when it accepts the data", () => {
    const sendBeacon = vi.fn(() => true);
    const fetch = vi.fn();
    sendVisit(payload, { sendBeacon, fetch });
    expect(sendBeacon).toHaveBeenCalledWith(VISIT_ENDPOINT, JSON.stringify(payload));
    expect(fetch).not.toHaveBeenCalled();
  });

  it("falls back to fetch with keepalive when sendBeacon refuses or is missing", () => {
    const fetch = vi.fn(async () => new Response(null, { status: 204 }));
    sendVisit(payload, { sendBeacon: () => false, fetch });
    sendVisit(payload, { fetch });
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(fetch).toHaveBeenCalledWith(VISIT_ENDPOINT, { method: "POST", body: JSON.stringify(payload), keepalive: true, credentials: "omit" });
  });

  it("swallows a sendBeacon that throws, a fetch that throws and a fetch that rejects", async () => {
    const rejected = vi.fn(() => Promise.reject(new TypeError("offline")));
    expect(() =>
      sendVisit(payload, {
        sendBeacon: () => {
          throw new Error("boom");
        },
        fetch: rejected,
      }),
    ).not.toThrow();
    expect(() =>
      sendVisit(payload, {
        fetch: () => {
          throw new Error("boom");
        },
      }),
    ).not.toThrow();
    // let the rejected promise settle: an unhandled rejection would fail the run
    await new Promise((r) => setTimeout(r, 0));
    expect(rejected).toHaveBeenCalled();
  });

  it("does nothing without sendBeacon or fetch", () => {
    expect(() => sendVisit(payload, {})).not.toThrow();
  });
});
