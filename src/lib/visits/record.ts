import { isDoorError, type DoorsBackend, type SiteVisitArgs, type SiteVisitKind } from "@/lib/forms/backend/types";
import type { Env } from "@/lib/forms/config";
import { requestIp } from "@/lib/forms/ip";
import type { FormLogger } from "@/lib/forms/log";
import type { FormsRuntime } from "@/lib/forms/pipeline";
import { deviceFromWidth, isBot, isPrefetch, isTrackedPath, optedOut, sourceGroup } from "./classify";
import { ipCode, visitorCode } from "./visitor-code";

/**
 * The server side of the visit counts. handleVisit runs for each beacon the
 * browser sends (src/app/api/visit/route.ts); conversionTracker logs a saved
 * guest registration, contact message or RSVP with the same day's visitor
 * code (src/lib/forms/action-deps.ts). Both drop bots, browsers that send
 * Do Not Track or Global Privacy Control, and requests without a trusted IP.
 * Nothing here throws: a failure is logged (no personal values, log.ts) and
 * the visit is simply not counted.
 */

type HeaderReader = { get(name: string): string | null };

export type VisitDeps = {
  runtime: FormsRuntime<DoorsBackend>;
  env: Env;
  now: Date;
  log: FormLogger;
};

export type VisitOutcome =
  | "recorded"
  | `skipped:${"not_configured" | "prefetch" | "cross_site" | "opted_out" | "bot" | "body" | "path" | "no_ip" | "rate_limited" | "failed"}`;

/** The largest beacon body read; anything longer is not a page view. */
export const MAX_VISIT_BODY = 2048;

const CONTROL = /[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g;
const HOST = /^[a-z0-9]([a-z0-9.-]*[a-z0-9])?$/;

/** Lower case, control and invisible format characters removed, trimmed, at most 100 characters; empty is null. */
export function cleanUtm(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const v = [...value.replace(CONTROL, "").trim().toLowerCase()].slice(0, 100).join("").trim();
  return v === "" ? null : v;
}

/** A plain host name, lower case, or null. */
export function cleanHost(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const v = value.trim().toLowerCase();
  return v.length <= 253 && HOST.test(v) ? v : null;
}

/** The path without query string or fragment, or null when it is not a public page path. */
export function cleanPath(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const path = value.split(/[?#]/, 1)[0];
  if (path.length > 300 || /[\s\u0000-\u001f\u007f-\u009f]/.test(path)) return null;
  return path;
}

/** Our own site's hosts: the request's Host and SITE_HOSTNAME, with or without www. */
function ownHosts(headers: HeaderReader, siteHostname: string | null): Set<string> {
  const hosts = new Set<string>();
  for (const raw of [headers.get("host"), siteHostname]) {
    const h = raw?.split(":")[0]?.trim().toLowerCase().replace(/^www\./, "");
    if (h) {
      hosts.add(h);
      hosts.add(`www.${h}`);
    }
  }
  return hosts;
}

/**
 * The beacon is always sent by our own pages, so a browser that says the
 * request came from anywhere else (Sec-Fetch-Site: cross-site, same-site or
 * none) is another site or a typed URL, not a page view. Browsers that do
 * not send the header are still counted.
 */
function isCrossSite(headers: HeaderReader): boolean {
  const site = headers.get("sec-fetch-site");
  return site !== null && site.trim().toLowerCase() !== "same-origin";
}

/** Vercel's country header, trusted only on Vercel, which sets it itself. */
function country(headers: HeaderReader, env: Env): string | null {
  if (env.VERCEL !== "1") return null;
  const c = headers.get("x-vercel-ip-country")?.trim() ?? "";
  return /^[A-Z]{2}$/.test(c) ? c : null;
}

type Who = { ok: true; code: string; ipCode: string; runtime: Extract<FormsRuntime<DoorsBackend>, { ok: true }> } | { ok: false; reason: "not_configured" | "opted_out" | "bot" | "no_ip" };

/** The visitor's code for today, or why this request is not counted. */
function who(headers: HeaderReader, deps: VisitDeps): Who {
  const { runtime } = deps;
  if (!runtime.ok) return { ok: false, reason: "not_configured" };
  if (optedOut(headers)) return { ok: false, reason: "opted_out" };
  const ua = headers.get("user-agent");
  if (isBot(ua)) return { ok: false, reason: "bot" };
  const ip = requestIp(headers, deps.env, runtime.config.backend);
  if (!ip.ok) return { ok: false, reason: "no_ip" };
  const salt = runtime.config.ipHashSalt;
  return { ok: true, code: visitorCode(ip.ip, ua!, salt, deps.now), ipCode: ipCode(ip.ip, salt, deps.now), runtime };
}

async function record(runtime: Extract<FormsRuntime<DoorsBackend>, { ok: true }>, args: Omit<SiteVisitArgs, "p_gate_secret">, log: FormLogger): Promise<VisitOutcome> {
  try {
    await runtime.backend.recordSiteVisit({ p_gate_secret: runtime.config.gateSecret, ...args });
    return "recorded";
  } catch (error) {
    if (isDoorError(error) && error.code === "PT429") return "skipped:rate_limited";
    log(isDoorError(error) && error.code === "PT400" ? "warn" : "error", "visit_failed", {
      step: args.p_kind,
      code: isDoorError(error) ? error.code : "unknown",
      reason: isDoorError(error) ? error.reason : undefined,
      detail: isDoorError(error) ? (error.detail ?? undefined) : undefined,
    });
    return "skipped:failed";
  }
}

/** One beacon: checks, then one row through record_site_visit. Never throws. */
export async function handleVisit(headers: HeaderReader, bodyText: string, deps: VisitDeps): Promise<VisitOutcome> {
  try {
    if (!deps.runtime.ok) return "skipped:not_configured";
    if (isPrefetch(headers)) return "skipped:prefetch";
    if (isCrossSite(headers)) return "skipped:cross_site";
    if (bodyText.length > MAX_VISIT_BODY) return "skipped:body";
    let body: Record<string, unknown>;
    try {
      const parsed: unknown = JSON.parse(bodyText);
      if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return "skipped:body";
      body = parsed as Record<string, unknown>;
    } catch {
      return "skipped:body";
    }
    if (typeof body.p !== "string") return "skipped:body";
    const path = cleanPath(body.p);
    if (path === null || !isTrackedPath(path)) return "skipped:path";

    const visitor = who(headers, deps);
    if (!visitor.ok) return `skipped:${visitor.reason}`;

    const landing = body.l === 1 || body.l === true;
    const ref = landing ? cleanHost(body.r) : null;
    const referrerHost = ref && !ownHosts(headers, visitor.runtime.config.siteHostname).has(ref) ? ref : null;
    const ownReferrer = ref !== null && referrerHost === null;
    const utmSource = cleanUtm(body.s);
    const utmMedium = cleanUtm(body.m);
    const utmCampaign = cleanUtm(body.c);
    // A campaign link without utm_source still came from somewhere outside: other.
    const source =
      utmSource === null && (utmMedium !== null || utmCampaign !== null) && referrerHost === null
        ? "other"
        : ownReferrer && utmSource === null
          ? null
          : sourceGroup({ utmSource, referrerHost, landing });
    return await record(
      visitor.runtime,
      {
        p_kind: "view",
        p_visitor_code: visitor.code,
        p_path: path,
        p_referrer_host: referrerHost,
        p_source: source,
        p_utm_source: utmSource,
        p_utm_medium: utmMedium,
        p_utm_campaign: utmCampaign,
        p_device: deviceFromWidth(body.w),
        p_country: country(headers, deps.env),
        p_ip_code: visitor.ipCode,
      },
      deps.log,
    );
  } catch {
    deps.log("error", "visit_failed", { step: "handler" });
    return "skipped:failed";
  }
}

export type ConversionKind = Exclude<SiteVisitKind, "view">;
export type ConversionTracker = (kind: ConversionKind) => Promise<void>;

/**
 * For a form's Server Action: logs a saved form with today's visitor code,
 * or null when this visitor is not counted (bot, Do Not Track or Global
 * Privacy Control, no trusted IP, forms not set up). The returned function
 * throws on a database failure; the pipeline catches it (logConversion), so
 * the form never fails because of it.
 */
export function conversionTracker(headers: HeaderReader, deps: VisitDeps): ConversionTracker | null {
  try {
    const visitor = who(headers, deps);
    if (!visitor.ok) return null;
    const { runtime, code } = visitor;
    return async (kind) => {
      await runtime.backend.recordSiteVisit({
        p_gate_secret: runtime.config.gateSecret,
        p_kind: kind,
        p_visitor_code: code,
        p_path: null,
        p_referrer_host: null,
        p_source: null,
        p_utm_source: null,
        p_utm_medium: null,
        p_utm_campaign: null,
        p_device: null,
        p_country: null,
        p_ip_code: null,
      });
    };
  } catch {
    return null;
  }
}
