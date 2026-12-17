import { createHmac } from "node:crypto";
import { indiaDate } from "@/lib/forms/visit-dates";

/**
 * The daily visitor code for the visit counts: 32 hex characters, HMAC-SHA256
 * of the visitor's IP and user agent under a key that changes every India day
 * (itself an HMAC of the date under the server's IP_HASH_SALT, the forms'
 * salt). The same visitor gets the same code all day, so unique visitors can
 * be counted per day, and a new code the next day, so days cannot be linked.
 * The IP and user agent are never stored or logged; only this code is.
 */
export function visitorCode(ip: string, userAgent: string, salt: string, now: Date): string {
  return createHmac("sha256", dayKey(salt, now)).update(`${ip}\n${userAgent}`).digest("hex").slice(0, 32);
}

/**
 * The daily IP code: as the visitor code, from the IP alone, so the per-IP
 * page view limit holds when one IP keeps changing its user agent. Used only
 * for that limit (kept a day in the forms' rate-limit table), never stored
 * with the visits.
 */
export function ipCode(ip: string, salt: string, now: Date): string {
  return createHmac("sha256", dayKey(salt, now)).update(`ip\n${ip}`).digest("hex").slice(0, 32);
}

function dayKey(salt: string, now: Date): Buffer {
  if (!salt) throw new Error("IP_HASH_SALT is empty");
  return createHmac("sha256", salt).update(`ptc-visitor-day:${indiaDate(now)}`).digest();
}
