import { describe, expect, it, vi } from "vitest";
import { meetingGate, parseMeetingNumber } from "./meeting-gate";

describe("parseMeetingNumber", () => {
  it("accepts plain meeting numbers only", () => {
    expect(parseMeetingNumber("105")).toBe(105);
    for (const v of ["0", "007", "-1", "1e3", "abc", "1234567", "", "12.5"]) expect(parseMeetingNumber(v)).toBeNull();
  });
});

describe("meetingGate (W1: unknown and draft numbers are a real 404)", () => {
  it("knows published numbers, and asks again for a number it does not know", async () => {
    let published = [104, 105];
    const list = vi.fn(async () => published);
    let t = 0;
    const gate = meetingGate(list, 60_000, () => t);
    expect(await gate(105)).toBe(true);
    expect(await gate(104)).toBe(true);
    expect(list).toHaveBeenCalledTimes(1);
    expect(await gate(500)).toBe(false);
    published = [104, 105, 106];
    expect(await gate(106)).toBe(true);
    t = 61_000;
    published = [104];
    expect(await gate(105)).toBe(false);
  });

  it("answers null when the numbers cannot be read, so the page decides", async () => {
    const gate = meetingGate(async () => {
      throw new Error("down");
    });
    expect(await gate(105)).toBeNull();
  });
});
