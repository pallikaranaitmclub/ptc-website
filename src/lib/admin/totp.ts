/**
 * Authenticator app codes for the fake sign-in and the tests (RFC 6238 on
 * RFC 4226: HMAC-SHA-1, 30 second steps, 6 digits), with node:crypto only.
 * The real sign-in never runs this: Supabase Auth checks the codes itself.
 */
import { createHmac, timingSafeEqual } from "node:crypto";

const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
const STEP_SECONDS = 30;

export function base32Encode(bytes: Uint8Array): string {
  let bits = 0;
  let value = 0;
  let out = "";
  for (const byte of bytes) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += ALPHABET[(value << (5 - bits)) & 31];
  return out;
}

/** Ignores case, spaces and "=" padding; any other character is skipped. */
export function base32Decode(text: string): Buffer {
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (const ch of text.toUpperCase()) {
    const i = ALPHABET.indexOf(ch);
    if (i < 0) continue;
    value = (value << 5) | i;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}

function codeForStep(secret: string, step: number): string {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const mac = createHmac("sha1", base32Decode(secret)).update(counter).digest();
  const offset = mac[mac.length - 1] & 15;
  const number = ((mac[offset] & 127) << 24) | (mac[offset + 1] << 16) | (mac[offset + 2] << 8) | mac[offset + 3];
  return String(number % 1_000_000).padStart(6, "0");
}

/** The 6 digit code an authenticator app shows for this key at this time. */
export function totpCode(secret: string, at: Date): string {
  return codeForStep(secret, Math.floor(at.getTime() / 1000 / STEP_SECONDS));
}

/** True for the code of the current 30 second step, or of the step just before or after it. */
export function totpMatches(secret: string, code: string, at: Date): boolean {
  if (!/^\d{6}$/.test(code)) return false;
  const step = Math.floor(at.getTime() / 1000 / STEP_SECONDS);
  const given = Buffer.from(code);
  let ok = false;
  for (const s of [step - 1, step, step + 1]) {
    if (s >= 0 && timingSafeEqual(given, Buffer.from(codeForStep(secret, s)))) ok = true;
  }
  return ok;
}
