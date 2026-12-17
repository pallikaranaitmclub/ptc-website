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
  if (!salt) throw new Error("IP_HASH_SALT is empty");
  const dayKey = createHmac("sha256", salt).update(`ptc-visitor-day:${indiaDate(now)}`).digest();
  return createHmac("sha256", dayKey).update(`${ip}\n${userAgent}`).digest("hex").slice(0, 32);
}
