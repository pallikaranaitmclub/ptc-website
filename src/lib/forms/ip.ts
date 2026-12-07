import { createHmac } from "node:crypto";
import { isIP } from "node:net";
import type { BackendKind, Env } from "./config";

type HeaderReader = { get(name: string): string | null };

/**
 * Which visitor IP the forms trust, used only to build the rate-limit hash
 * below and to tell Turnstile who asked. Never stored, never logged.
 *
 * x-forwarded-for is never trusted: anyone can send it. We read only a header
 * the host itself sets and overwrites:
 * - TRUSTED_IP_HEADER, when set, names the one header to read (for a host
 *   other than Vercel, e.g. cf-connecting-ip behind a Cloudflare proxy).
 * - On Vercel (VERCEL=1), x-vercel-forwarded-for, then x-real-ip. Both are
 *   set by Vercel's edge. This holds only while nothing proxies in front of
 *   Vercel, so keep the Cloudflare DNS record "DNS only", not proxied.
 *   https://vercel.com/docs/headers/request-headers
 */
export function trustedIpHeaders(env: Env): string[] {
  const override = env.TRUSTED_IP_HEADER?.trim().toLowerCase();
  if (override) return [override];
  if (env.VERCEL === "1") return ["x-vercel-forwarded-for", "x-real-ip"];
  return [];
}

/**
 * The visitor's IP from the first trusted header that holds a valid address,
 * else null. If a trusted header holds a list, the last entry is the one the
 * trusted proxy itself added.
 */
export function clientIp(headers: HeaderReader, env: Env): string | null {
  for (const name of trustedIpHeaders(env)) {
    const raw = headers.get(name);
    if (!raw) continue;
    const last = raw.split(",").pop()?.trim() ?? "";
    if (isIP(last) !== 0) return last;
  }
  return null;
}

/** Stands in for the visitor IP with the fake backend only, when no trusted header is set (local use). */
export const LOCAL_DEV_IP = "127.0.0.1";

export type RequestIp = { ok: true; ip: string } | { ok: false; reason: "no_trusted_ip_header" | "trusted_ip_missing" };

/**
 * The IP the forms use for this request, failing closed. Without a trusted IP
 * the real database is never called, so visitors are not silently lumped into
 * one rate-limit bucket. Only the fake backend (refused in production, see
 * config.ts) falls back to one fixed local value.
 */
export function requestIp(headers: HeaderReader, env: Env, backend: BackendKind | null): RequestIp {
  const ip = clientIp(headers, env);
  if (ip) return { ok: true, ip };
  if (backend === "fake") return { ok: true, ip: LOCAL_DEV_IP };
  return { ok: false, reason: trustedIpHeaders(env).length === 0 ? "no_trusted_ip_header" : "trusted_ip_missing" };
}

/** HMAC-SHA256 of the IP with the server's salt, as 64 hex characters. */
export function hashIp(ip: string, salt: string): string {
  if (!salt) throw new Error("IP_HASH_SALT is empty");
  return createHmac("sha256", salt).update(ip).digest("hex");
}
