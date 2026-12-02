import { describe, expect, it } from "vitest";
import { parseWishPage } from "./wishes";

describe("parseWishPage (H6)", () => {
  it.each([
    [undefined, 1],
    ["1", 1],
    ["2", 2],
    ["0", 1],
    ["-3", 1],
    ["abc", 1],
    ["2.5", 1],
    [["3", "4"], 3],
    ["9999", 500],
  ] as const)("%j -> %i", (value, page) => {
    expect(parseWishPage(value as string | string[] | undefined)).toBe(page);
  });
});
