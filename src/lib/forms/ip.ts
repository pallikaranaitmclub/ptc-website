import { createHmac } from "node:crypto";

type HeaderReader = { get(name: string): string | null };

/**
 * The visitor's IP address: the first hop of x-forwarded-for, else
 * x-real-ip. Used only to build the hash below and to tell Turnstile who
 * asked. Never stored, never logged.
 */
export function clientIp(headers: HeaderReader): string | null {
  const forwarded = headers.get("x-forwarded-for");
  const first = forwarded?.split(",")[0]?.trim();
  if (first) return first;
  const real = headers.get("x-real-ip")?.trim();
  return real || null;
}

/** HMAC-SHA256 of the IP with the server's salt, as 64 hex characters. */
export function hashIp(ip: string, salt: string): string {
  if (!salt) throw new Error("IP_HASH_SALT is empty");
  return createHmac("sha256", salt).update(ip).digest("hex");
}
