import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("next/headers", () => ({ headers: async () => new Headers() }));

import { actionDeps } from "./action-deps";

// The browser tests fix the server's clock (PTC_TEST_NOW). The form pipeline
// checks a visit date against the coming Sundays from deps.now, so it must use
// the same clock as the pages, or the tests would depend on the real date.
describe("actionDeps: the time the form pipeline uses", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("is the test clock when one is set", async () => {
    vi.stubEnv("PTC_TEST_NOW", "2026-12-02T05:30:00.000Z");
    const deps = await actionDeps("visit");
    expect(deps.now.toISOString()).toBe("2026-12-02T05:30:00.000Z");
  });

  it("is the real time without a test clock", async () => {
    vi.stubEnv("PTC_TEST_NOW", "");
    const before = Date.now();
    const deps = await actionDeps("visit");
    expect(deps.now.getTime()).toBeGreaterThanOrEqual(before);
    expect(deps.now.getTime()).toBeLessThanOrEqual(Date.now());
  });
});
