import { describe, expect, it } from "vitest";
import { E2E_CLOCK_FLAG, readTestClock, serverNow } from "./test-clock";

describe("test clock (refused in production, like the fake backend)", () => {
  it("is off unless PTC_TEST_NOW is set", () => {
    expect(readTestClock({})).toBeNull();
    expect(readTestClock({ PTC_TEST_NOW: "  " })).toBeNull();
  });

  it("reads an ISO UTC instant in development and tests", () => {
    expect(readTestClock({ PTC_TEST_NOW: "2026-12-13T10:30:00Z", NODE_ENV: "test" })?.toISOString()).toBe("2026-12-13T10:30:00.000Z");
    expect(serverNow({ PTC_TEST_NOW: "2026-12-13T10:30:00.000Z", NODE_ENV: "development" }).toISOString()).toBe(
      "2026-12-13T10:30:00.000Z",
    );
  });

  it("refuses a Vercel production deploy, even with the test flag", () => {
    expect(() => readTestClock({ PTC_TEST_NOW: "2026-12-13T10:30:00Z", VERCEL_ENV: "production", [E2E_CLOCK_FLAG]: "1" })).toThrow(
      /not allowed/,
    );
  });

  it("refuses a production build without the browser-test flag", () => {
    expect(() => readTestClock({ PTC_TEST_NOW: "2026-12-13T10:30:00Z", NODE_ENV: "production" })).toThrow(/not allowed/);
    expect(readTestClock({ PTC_TEST_NOW: "2026-12-13T10:30:00Z", NODE_ENV: "production", [E2E_CLOCK_FLAG]: "1" })).not.toBeNull();
  });

  it("refuses anything that is not an ISO UTC instant", () => {
    expect(() => readTestClock({ PTC_TEST_NOW: "13 Dec 2026", NODE_ENV: "test" })).toThrow(/PTC_TEST_NOW/);
  });

  it("uses the real time when the test clock is off", () => {
    const before = Date.now();
    const now = serverNow({}).getTime();
    expect(now).toBeGreaterThanOrEqual(before);
    expect(now - before).toBeLessThan(1000);
  });
});
