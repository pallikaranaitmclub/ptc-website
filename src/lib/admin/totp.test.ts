import { describe, expect, it } from "vitest";
import { base32Decode, base32Encode, totpCode, totpMatches } from "./totp";

/** RFC 6238, appendix B: the SHA-1 test secret is the ASCII text "12345678901234567890". */
const RFC_SECRET = base32Encode(Buffer.from("12345678901234567890", "ascii"));
const at = (seconds: number) => new Date(seconds * 1000);

describe("authenticator app codes (RFC 6238, SHA-1, 30 seconds, 6 digits)", () => {
  it("gives the RFC test values (their last 6 digits)", () => {
    expect(totpCode(RFC_SECRET, at(59))).toBe("287082");
    expect(totpCode(RFC_SECRET, at(1111111109))).toBe("081804");
    expect(totpCode(RFC_SECRET, at(1111111111))).toBe("050471");
    expect(totpCode(RFC_SECRET, at(1234567890))).toBe("005924");
    expect(totpCode(RFC_SECRET, at(2000000000))).toBe("279037");
  });

  it("base32 goes there and back, ignoring case, spaces and padding", () => {
    expect(RFC_SECRET).toBe("GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ");
    expect(base32Decode("gezd gnbv gy3t qojq gezd gnbv gy3t qojq==").toString("ascii")).toBe("12345678901234567890");
  });

  it("accepts the code of this step and of one step either side, and nothing else", () => {
    const now = at(1111111111);
    expect(totpMatches(RFC_SECRET, totpCode(RFC_SECRET, now), now)).toBe(true);
    expect(totpMatches(RFC_SECRET, totpCode(RFC_SECRET, at(1111111111 - 30)), now)).toBe(true);
    expect(totpMatches(RFC_SECRET, totpCode(RFC_SECRET, at(1111111111 + 30)), now)).toBe(true);
    expect(totpMatches(RFC_SECRET, totpCode(RFC_SECRET, at(1111111111 - 90)), now)).toBe(false);
    expect(totpMatches(RFC_SECRET, "000000", now)).toBe(false);
    expect(totpMatches(RFC_SECRET, "05047", now)).toBe(false);
    expect(totpMatches(RFC_SECRET, "", now)).toBe(false);
  });
});
