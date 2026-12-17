/**
 * The browser side of the visit counts, used by VisitBeacon
 * (src/components/site/VisitBeacon.tsx). No cookies and no storage: one small
 * POST per page the visitor actually opens. Pure functions with the browser
 * APIs passed in, so they can be tested without a browser.
 */

export const VISIT_ENDPOINT = "/api/visit";

/**
 * Set on the site's not-found page (src/app/not-found.tsx), which also shows
 * for an unknown meeting or topic number (the rewrite in src/proxy.ts). A
 * page that carries it is not counted, so 404s and scanner probes never
 * become top pages.
 */
export const NOT_FOUND_MARKER = "data-not-found";

/** What the page knows when it opens. */
export type PageFacts = {
  pathname: string;
  /** location.search, for the utm_* values only; nothing else from it is sent. */
  search: string;
  /** document.referrer */
  referrer: string;
  /** location.hostname */
  ownHost: string;
  /** screen.width in CSS pixels */
  screenWidth: number;
  /** navigator.doNotTrack */
  doNotTrack: string | null | undefined;
  /** navigator.globalPrivacyControl (not in every browser) */
  globalPrivacyControl: boolean | undefined;
  /** document.prerendering: the browser is loading the page in advance, nobody sees it yet */
  prerendering: boolean;
  /** The first page of this visit (a full page load); false after a click inside the site. */
  landing: boolean;
  /** The page shown is the site's not-found page (it carries NOT_FOUND_MARKER). */
  notFound: boolean;
};

/** p path, r referrer host ("" when none or our own), s/m/c utm source, medium and campaign, w screen width, l 1 on the landing page. */
export type VisitPayload = { p: string; r: string; s?: string; m?: string; c?: string; w: number; l: 0 | 1 };

const bare = (host: string) => host.toLowerCase().replace(/^www\./, "");

/** The beacon's body, or null when this page view must not be counted. */
export function buildVisitPayload(page: PageFacts): VisitPayload | null {
  if (page.prerendering || page.notFound) return null;
  if (page.doNotTrack === "1" || page.globalPrivacyControl === true) return null;
  const lower = page.pathname.toLowerCase();
  if (lower === "/admin" || lower.startsWith("/admin/")) return null;

  let r = "";
  if (page.landing && page.referrer) {
    try {
      const host = new URL(page.referrer).hostname;
      if (bare(host) !== bare(page.ownHost)) r = host;
    } catch {
      r = "";
    }
  }
  const payload: VisitPayload = { p: page.pathname, r, w: page.screenWidth, l: page.landing ? 1 : 0 };
  let params: URLSearchParams;
  try {
    params = new URLSearchParams(page.search);
  } catch {
    params = new URLSearchParams();
  }
  const s = params.get("utm_source");
  const m = params.get("utm_medium");
  const c = params.get("utm_campaign");
  if (s) payload.s = s.slice(0, 200);
  if (m) payload.m = m.slice(0, 200);
  if (c) payload.c = c.slice(0, 200);
  return payload;
}

export type BeaconApis = {
  sendBeacon?: (url: string, data: string) => boolean;
  fetch?: (url: string, init: RequestInit) => Promise<unknown>;
};

/**
 * Sends the payload with navigator.sendBeacon, else fetch with keepalive.
 * Never throws and never waits: a failure only means one visit is not counted.
 */
export function sendVisit(payload: VisitPayload, apis: BeaconApis): void {
  const body = JSON.stringify(payload);
  try {
    if (apis.sendBeacon?.(VISIT_ENDPOINT, body)) return;
  } catch {
    // fall through to fetch
  }
  try {
    apis.fetch?.(VISIT_ENDPOINT, { method: "POST", body, keepalive: true, credentials: "omit" })?.catch?.(() => {});
  } catch {
    // not counted
  }
}
