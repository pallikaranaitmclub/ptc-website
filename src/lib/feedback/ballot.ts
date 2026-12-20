import { randomBytes } from "node:crypto";

/**
 * A guest's ballot token: 32 random bytes as base64url (43 characters of
 * A-Z a-z 0-9 _ -), as room_cast_vote wants (32 to 128 of those). The server
 * keeps it in an httpOnly cookie scoped to the room's path; the database
 * stores only its sha256. The same token is the guest's key for rating the
 * meeting, so a rating sent again updates the first one.
 */
export const BALLOT_TOKEN_PATTERN = /^[A-Za-z0-9_-]{32,128}$/;

export const BALLOT_COOKIE = "ptc-room-ballot";

/** Long enough to cover the room's whole window (the meeting day and 7 days after). */
export const BALLOT_MAX_AGE_SECONDS = 10 * 86_400;

export function newBallotToken(): string {
  return randomBytes(32).toString("base64url");
}

export const validBallot = (v: string | null | undefined): v is string => typeof v === "string" && BALLOT_TOKEN_PATTERN.test(v);

/** httpOnly, SameSite Lax, Secure in production, sent only to this room's pages. */
export function ballotCookieOptions(code: string, production = process.env.NODE_ENV === "production") {
  return { httpOnly: true, sameSite: "lax", secure: production, path: `/m/${code}`, maxAge: BALLOT_MAX_AGE_SECONDS } as const;
}

type CookieStore = {
  get(name: string): { value: string } | undefined;
  set(name: string, value: string, options: ReturnType<typeof ballotCookieOptions>): unknown;
};

/** The ballot cookie of one room: read the token, or make a new one and set it. */
export function ballotJar(code: string, store: CookieStore, production = process.env.NODE_ENV === "production") {
  return {
    current(): string | null {
      const v = store.get(BALLOT_COOKIE)?.value;
      return validBallot(v) ? v : null;
    },
    issue(): string {
      const token = newBallotToken();
      store.set(BALLOT_COOKIE, token, ballotCookieOptions(code, production));
      return token;
    },
  };
}
