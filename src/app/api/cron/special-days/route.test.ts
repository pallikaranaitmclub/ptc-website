import { beforeEach, describe, expect, it, vi } from "vitest";

const run = vi.hoisted(() => vi.fn());
vi.mock("@/lib/special-days/runtime", () => ({ runSpecialDaysFromEnv: run }));
import { GET } from "./route";

const SECRET = "test-cron-secret-not-real-0123456789";
const call = (auth?: string) => GET(new Request("https://club.example.com/api/cron/special-days", { headers: auth ? { authorization: auth } : {} }));

describe("GET /api/cron/special-days", () => {
  beforeEach(() => {
    run.mockReset().mockResolvedValue("sent");
    vi.stubEnv("CRON_SECRET", SECRET);
  });
  it("refuses without the secret and never runs", async () => {
    expect((await call()).status).toBe(401);
    expect((await call("Bearer wrong")).status).toBe(401);
    vi.stubEnv("CRON_SECRET", "");
    expect((await call(`Bearer ${SECRET}`)).status).toBe(503);
    expect(run).not.toHaveBeenCalled();
  });
  it("answers with the outcome only", async () => {
    const res = await call(`Bearer ${SECRET}`);
    expect([res.status, await res.json()]).toEqual([200, { outcome: "sent" }]);
    run.mockRejectedValue(new Error("asha.test@example.com"));
    const bad = await call(`Bearer ${SECRET}`);
    expect(bad.status).toBe(500);
    expect(await bad.text()).not.toContain("@");
  });
});
