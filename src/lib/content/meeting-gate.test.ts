import { describe, expect, it, vi } from "vitest";
import { meetingGate, numberCheck, parseMeetingNumber } from "./meeting-gate";

describe("parseMeetingNumber", () => {
  it("accepts plain meeting numbers only", () => {
    expect(parseMeetingNumber("105")).toBe(105);
    for (const v of ["0", "007", "-1", "1e3", "abc", "1234567", "", "12.5", "%31%30%35", "%"]) expect(parseMeetingNumber(v)).toBeNull();
  });
});

describe("meetingGate (W1: unknown and draft numbers are a real 404)", () => {
  it("knows published numbers, and asks again for a number it does not know", async () => {
    let published = [104, 105];
    const list = vi.fn(async () => published);
    let t = 0;
    const gate = meetingGate(list, { now: () => t });
    expect(await gate(105)).toBe(true);
    expect(await gate(104)).toBe(true);
    expect(list).toHaveBeenCalledTimes(1);
    t = 10_000;
    published = [104, 105, 106];
    expect(await gate(106)).toBe(true);
    t = 71_000;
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

describe("R2 meetingGate does not let unknown numbers reach the database on every request", () => {
  it("caches the whole set for the TTL whether the number is found or not", async () => {
    const list = vi.fn(async () => [104, 105]);
    let t = 0;
    const gate = meetingGate(list, { now: () => t });
    expect(await gate(105)).toBe(true);
    for (let i = 0; i < 20; i++) expect(await gate(500)).toBe(false);
    t = 5_000;
    expect(await gate(501)).toBe(false);
    expect(list).toHaveBeenCalledTimes(1);
  });

  it("on a miss asks again at most once every 10 seconds", async () => {
    const list = vi.fn(async () => [104, 105]);
    let t = 0;
    const gate = meetingGate(list, { now: () => t });
    await gate(105);
    t = 10_000;
    expect(await gate(500)).toBe(false);
    expect(list).toHaveBeenCalledTimes(2);
    t = 15_000;
    expect(await gate(501)).toBe(false);
    expect(list).toHaveBeenCalledTimes(2);
    t = 20_000;
    expect(await gate(502)).toBe(false);
    expect(list).toHaveBeenCalledTimes(3);
  });

  it("100 concurrent unknown numbers make at most one call", async () => {
    let release: () => void = () => {};
    const list = vi.fn(() => new Promise<number[]>((resolve) => (release = () => resolve([104, 105]))));
    const gate = meetingGate(list, { now: () => 0 });
    const answers = Promise.all(Array.from({ length: 100 }, (_, i) => gate(600 + i)));
    release();
    expect(await answers).toEqual(Array(100).fill(false));
    expect(list).toHaveBeenCalledTimes(1);
  });

  it("a number above the highest published number plus 1000 is not found without asking again", async () => {
    const list = vi.fn(async () => [104, 105]);
    let t = 0;
    const gate = meetingGate(list, { now: () => t });
    await gate(105);
    t = 30_000;
    expect(await gate(1106)).toBe(false);
    expect(await gate(999_999)).toBe(false);
    expect(list).toHaveBeenCalledTimes(1);
    expect(await gate(1105)).toBe(false);
    expect(list).toHaveBeenCalledTimes(2);
  });

  it("when the database is down, failed reads are also limited to one every 10 seconds", async () => {
    const list = vi.fn(async (): Promise<number[]> => {
      throw new Error("down");
    });
    let t = 0;
    const gate = meetingGate(list, { now: () => t });
    expect(await Promise.all([gate(1), gate(2), gate(3)])).toEqual([null, null, null]);
    expect(await gate(4)).toBeNull();
    expect(list).toHaveBeenCalledTimes(1);
    t = 10_000;
    await gate(5);
    expect(list).toHaveBeenCalledTimes(2);
  });

  it("keeps using the last good set after it expires while the database is down, asking at most every 10 seconds", async () => {
    let up = true;
    const list = vi.fn(async () => {
      if (!up) throw new Error("down");
      return [104, 105];
    });
    let t = 0;
    const gate = meetingGate(list, { now: () => t });
    await gate(105);
    up = false;
    t = 61_000;
    expect(await gate(105)).toBe(true);
    for (let i = 0; i < 10; i++) expect(await gate(105)).toBe(true);
    expect(list).toHaveBeenCalledTimes(2);
  });
});

describe("numberCheck (the agenda page of a T360 meeting is a real 404)", () => {
  it("keeps each number's answer for the time given, then asks again", async () => {
    let site = new Set([106]);
    const check = vi.fn(async (n: number) => site.has(n));
    let t = 0;
    const isSite = numberCheck(check, { ttlMs: 60_000, now: () => t });
    expect(await isSite(106)).toBe(true);
    expect(await isSite(105)).toBe(false);
    expect(await isSite(106)).toBe(true);
    expect(check).toHaveBeenCalledTimes(2);
    site = new Set([105]);
    t = 60_000;
    expect(await isSite(105)).toBe(true);
    expect(await isSite(106)).toBe(false);
  });

  it("a failed check is null (the page decides) and is not kept; it keeps at most maxEntries numbers", async () => {
    let fail = true;
    const check = vi.fn(async (n: number) => {
      if (fail) throw new Error("down");
      return n > 0;
    });
    const isSite = numberCheck(check, { maxEntries: 2, now: () => 0 });
    expect(await isSite(1)).toBeNull();
    fail = false;
    expect(await isSite(1)).toBe(true);
    await isSite(2);
    await isSite(3);
    await isSite(1);
    expect(check).toHaveBeenCalledTimes(5);
  });
});
