import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

/**
 * A guest's ballot token, kept in an httpOnly cookie scoped to the room's
 * path. It is signed: a 16-byte random nonce and an HMAC-SHA256 of the nonce
 * and the room code under a server-only key, both base64url and joined with
 * no separator (22 + 43 = 65 characters of A-Z a-z 0-9 _ -, as the database
 * wants: 32 to 128 of those). The server issues one only after Turnstile has
 * passed, and treats a cookie as a known ballot only when its HMAC verifies
 * for this room, so a made-up cookie cannot skip Turnstile. The database
 * stores only the token's sha256. The same token is the guest's key for
 * rating the meeting, so a rating sent again updates the first one.
 */
export const BALLOT_TOKEN_PATTERN = /^[A-Za-z0-9_-]{32,128}$/;

export const BALLOT_COOKIE = "ptc-room-ballot";

/** Long enough to cover the room's whole window (the meeting day and 7 days after). */
export const BALLOT_MAX_AGE_SECONDS = 10 * 86_400;

const NONCE_LENGTH = 22; // 16 bytes as base64url
const SIGNED_PATTERN = /^[A-Za-z0-9_-]{65}$/;
const KEY_LABEL = "ptc.room-ballot-cookie.v1";

/**
 * The signing key, derived from the forms gate secret (FORMS_GATE_SECRET,
 * server-only) with a fixed label, so the secret itself is never used raw.
 */
export function ballotKey(gateSecret: string): Buffer {
  if (!gateSecret) throw new Error("the gate secret is empty");
  return createHmac("sha256", gateSecret).update(KEY_LABEL).digest();
}

const mac = (key: Buffer, nonce: string, code: string) => createHmac("sha256", key).update(`${nonce}.${code}`).digest("base64url");

/** A new signed token for this room. */
export function signBallot(key: Buffer, code: string): string {
  const nonce = randomBytes(16).toString("base64url");
  return nonce + mac(key, nonce, code);
}

/** The token when it is one the server signed for this room, else null. Constant-time compare. */
export function verifiedBallot(key: Buffer | null, code: string, value: string | null | undefined): string | null {
  if (!key || typeof value !== "string" || !SIGNED_PATTERN.test(value)) return null;
  const nonce = value.slice(0, NONCE_LENGTH);
  const given = Buffer.from(value.slice(NONCE_LENGTH));
  const expected = Buffer.from(mac(key, nonce, code));
  return given.length === expected.length && timingSafeEqual(given, expected) ? value : null;
}

/** httpOnly, SameSite Lax, Secure in production, sent only to this room's pages. */
export function ballotCookieOptions(code: string, production = process.env.NODE_ENV === "production") {
  return { httpOnly: true, sameSite: "lax", secure: production, path: `/m/${code}`, maxAge: BALLOT_MAX_AGE_SECONDS } as const;
}

type CookieStore = {
  get(name: string): { value: string } | undefined;
  set(name: string, value: string, options: ReturnType<typeof ballotCookieOptions>): unknown;
};

/**
 * The ballot cookie of one room: read the token (only a verified one), or
 * make a new signed one and set it. With no key (the forms are not set up)
 * nothing is known and nothing can be issued.
 */
export function ballotJar(code: string, store: CookieStore, key: Buffer | null, production = process.env.NODE_ENV === "production") {
  return {
    current(): string | null {
      return verifiedBallot(key, code, store.get(BALLOT_COOKIE)?.value);
    },
    issue(): string {
      if (!key) throw new Error("no ballot key");
      const token = signBallot(key, code);
      store.set(BALLOT_COOKIE, token, ballotCookieOptions(code, production));
      return token;
    },
  };
}
