import { describe, expect, it, vi } from "vitest";
import { BALLOT_COOKIE, BALLOT_TOKEN_PATTERN, ballotCookieOptions, ballotJar, ballotKey, signBallot, verifiedBallot } from "./ballot";

const ROOM_A = "0123456789abcdef";
const ROOM_B = "fedcba9876543210";
const KEY = ballotKey("test-gate-secret");

function cookieStore() {
  const jar = new Map<string, string>();
  const set = vi.fn((name: string, value: string) => jar.set(name, value));
  return { jar, set, store: { get: (n: string) => (jar.has(n) ? { value: jar.get(n)! } : undefined), set } };
}

/** The guest's ballot cookie: httpOnly, Secure in production, SameSite Lax, only for this room's path. */
describe("the ballot cookie", () => {
  it("is httpOnly, Lax, Secure in production and scoped to /m/<code>", () => {
    expect(ballotCookieOptions(ROOM_A, true)).toEqual({ httpOnly: true, sameSite: "lax", secure: true, path: `/m/${ROOM_A}`, maxAge: 864000 });
  });

  it("reads a token only when its signature verifies, and sets a new signed one on issue", () => {
    const { jar, set, store } = cookieStore();
    const b = ballotJar(ROOM_A, store, KEY, true);
    expect(b.current()).toBeNull();
    jar.set(BALLOT_COOKIE, "short");
    expect(b.current()).toBeNull();
    const token = b.issue();
    expect(set).toHaveBeenCalledWith(BALLOT_COOKIE, token, expect.objectContaining({ httpOnly: true, secure: true, sameSite: "lax", path: `/m/${ROOM_A}` }));
    expect(b.current()).toBe(token);
  });
});

/** A guest skips Turnstile only with a cookie the server signed for this room. */
describe("signed ballot tokens", () => {
  it("are a 22-character nonce and a 43-character HMAC, all as the database wants (32 to 128 of A-Z a-z 0-9 _ -)", () => {
    const t = signBallot(KEY, ROOM_A);
    expect(t).toMatch(/^[A-Za-z0-9_-]{65}$/);
    expect(BALLOT_TOKEN_PATTERN.test(t)).toBe(true);
    expect(signBallot(KEY, ROOM_A)).not.toBe(t);
  });

  it("a made-up, well-formed cookie is not a known ballot", () => {
    const { jar, store } = cookieStore();
    jar.set(BALLOT_COOKIE, "A".repeat(43));
    expect(ballotJar(ROOM_A, store, KEY).current()).toBeNull();
    jar.set(BALLOT_COOKIE, "A".repeat(65));
    expect(ballotJar(ROOM_A, store, KEY).current()).toBeNull();
    const real = signBallot(KEY, ROOM_A);
    const flipped = real.slice(0, 64) + (real[64] === "A" ? "B" : "A");
    expect(verifiedBallot(KEY, ROOM_A, flipped)).toBeNull();
  });

  it("a token signed for room A is not accepted for room B, nor under another key", () => {
    const t = signBallot(KEY, ROOM_A);
    expect(verifiedBallot(KEY, ROOM_A, t)).toBe(t);
    expect(verifiedBallot(KEY, ROOM_B, t)).toBeNull();
    expect(verifiedBallot(ballotKey("another-secret"), ROOM_A, t)).toBeNull();
    const { jar, store } = cookieStore();
    jar.set(BALLOT_COOKIE, t);
    expect(ballotJar(ROOM_B, store, KEY).current()).toBeNull();
  });

  it("with no key (forms not set up) nothing is known and nothing is issued", () => {
    const { jar, store } = cookieStore();
    jar.set(BALLOT_COOKIE, signBallot(KEY, ROOM_A));
    const b = ballotJar(ROOM_A, store, null);
    expect(b.current()).toBeNull();
    expect(() => b.issue()).toThrow();
  });

  it("the signing key is derived with a label, not the gate secret itself", () => {
    expect(ballotKey("s").equals(Buffer.from("s"))).toBe(false);
    expect(ballotKey("s").length).toBe(32);
  });
});
