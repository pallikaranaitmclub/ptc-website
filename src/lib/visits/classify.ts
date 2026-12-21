import type { DeviceKind, SourceGroup } from "@/lib/forms/backend/types";

/**
 * Pure checks for the visit counts (src/app/api/visit/route.ts and the client
 * beacon). Nothing here stores or logs what it reads.
 */

type HeaderReader = { get(name: string): string | null };

// Crawlers, link previews, test and audit tools, and command-line clients. An empty user agent counts as a bot.
const BOT =
  /bot\b|bot\/|crawl|spider|slurp|mediapartners|facebookexternalhit|facebot|whatsapp\/|telegram|skypeuripreview|discord|preview|headless|lighthouse|pagespeed|gtmetrix|pingdom|uptime|monitor|curl\/|wget\/|python|httpclient|java\/|go-http|axios|node-fetch|undici|okhttp|libwww|scrapy|phantomjs|selenium|puppeteer|playwright/i;

export function isBot(userAgent: string | null): boolean {
  return !userAgent || !userAgent.trim() || BOT.test(userAgent);
}

/** Do Not Track or Global Privacy Control: the browser asked not to be counted. */
export function optedOut(headers: HeaderReader): boolean {
  return headers.get("dnt")?.trim() === "1" || headers.get("sec-gpc")?.trim() === "1";
}

/** A speculative load (browser prefetch or prerender, or the Next.js router's prefetch), not a real visit. */
export function isPrefetch(headers: HeaderReader): boolean {
  const purpose = `${headers.get("sec-purpose") ?? ""} ${headers.get("purpose") ?? ""} ${headers.get("x-purpose") ?? ""}`.toLowerCase();
  return /prefetch|prerender|preview/.test(purpose) || headers.get("next-router-prefetch") !== null;
}

/** Sections never counted: the admin pages, the email pages (a stop link's path holds the member's token), the meeting rooms (/m/<code>) and the meeting-day screens. */
const UNTRACKED_SECTIONS = ["/admin", "/emails", "/m", "/members/meeting"] as const;

/** A public page path: from a single /, and never an admin or email page. */
export function isTrackedPath(path: string): boolean {
  if (!path.startsWith("/") || path.startsWith("//")) return false;
  const lower = path.toLowerCase();
  return !UNTRACKED_SECTIONS.some((s) => lower === s || lower.startsWith(`${s}/`));
}

/** Phone below 768px, tablet below 1024px, else desktop (CSS pixels of the screen). */
export function deviceFromWidth(width: unknown): DeviceKind | null {
  if (typeof width !== "number" || !Number.isFinite(width) || width < 1 || width > 20_000) return null;
  if (width < 768) return "phone";
  if (width < 1024) return "tablet";
  return "desktop";
}

const UTM_GROUPS: Record<string, SourceGroup> = {
  whatsapp: "whatsapp",
  wa: "whatsapp",
  google: "google",
  linkedin: "linkedin",
  instagram: "instagram",
  ig: "instagram",
  facebook: "facebook",
  fb: "facebook",
};

function hostGroup(host: string): SourceGroup {
  const h = host.toLowerCase();
  const is = (domain: string) => h === domain || h.endsWith(`.${domain}`);
  if (is("whatsapp.com") || is("whatsapp.net") || is("wa.me")) return "whatsapp";
  if (/(^|\.)google\.[a-z.]+$/.test(h)) return "google";
  if (is("linkedin.com") || is("lnkd.in")) return "linkedin";
  if (is("instagram.com")) return "instagram";
  if (is("facebook.com") || is("fb.com") || is("fb.me")) return "facebook";
  return "other";
}

/**
 * The source group of a page view: utm_source wins, then the referrer's host;
 * a landing page with neither is direct; a click inside the site has none.
 */
export function sourceGroup({ utmSource, referrerHost, landing }: { utmSource: string | null; referrerHost: string | null; landing: boolean }): SourceGroup | null {
  if (utmSource) return UTM_GROUPS[utmSource.toLowerCase()] ?? "other";
  if (referrerHost) return hostGroup(referrerHost);
  return landing ? "direct" : null;
}
