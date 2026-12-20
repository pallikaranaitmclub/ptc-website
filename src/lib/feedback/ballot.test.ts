import { describe, expect, it, vi } from "vitest";
import { BALLOT_COOKIE, ballotCookieOptions, ballotJar } from "./ballot";

/** The guest's ballot cookie: httpOnly, Secure in production, SameSite Lax, only for this room's path. */
describe("the ballot cookie", () => {
  it("is httpOnly, Lax, Secure in production and scoped to /m/<code>", () => {
    expect(ballotCookieOptions("0123456789abcdef", true)).toEqual({ httpOnly: true, sameSite: "lax", secure: true, path: "/m/0123456789abcdef", maxAge: 864000 });
  });

  it("reads a well-formed token only, and sets a new one on issue", () => {
    const jar = new Map<string, string>();
    const set = vi.fn((name: string, value: string) => jar.set(name, value));
    const store = { get: (n: string) => (jar.has(n) ? { value: jar.get(n)! } : undefined), set };
    const b = ballotJar("0123456789abcdef", store, true);
    expect(b.current()).toBeNull();
    jar.set(BALLOT_COOKIE, "short");
    expect(b.current()).toBeNull();
    const token = b.issue();
    expect(set).toHaveBeenCalledWith(BALLOT_COOKIE, token, expect.objectContaining({ httpOnly: true, secure: true, sameSite: "lax", path: "/m/0123456789abcdef" }));
    expect(b.current()).toBe(token);
  });
});
