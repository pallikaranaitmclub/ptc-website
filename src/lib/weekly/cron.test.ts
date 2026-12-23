/**
 * The cron route's guard and settings (spec "Weekly announcement cycle", A3):
 * Vercel cron sends "Authorization: Bearer <CRON_SECRET>"; anything else is
 * refused before the job reads anything. Secrets here are made up.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { cronAuthorized, handleWeeklyCron } from "./cron";
import { readWeeklyConfig } from "./config";
import type { WeeklyRun } from "./store";

const SECRET = "test-cron-secret-not-real-0123456789";
const request = (auth?: string) => new Request("https://club.example.com/api/cron/weekly", { headers: auth ? { authorization: auth } : {} });
const RUN: WeeklyRun = { outcome: "ok", meetingNumber: 106, message: "roles_open", sent: 2, failed: 0, codes: [] };

describe("cronAuthorized", () => {
  it("accepts exactly Bearer and the secret", () => {
    expect(cronAuthorized(`Bearer ${SECRET}`, SECRET)).toBe(true);
    expect(cronAuthorized(`Bearer ${SECRET}x`, SECRET)).toBe(false);
    expect(cronAuthorized(`bearer ${SECRET}`, SECRET)).toBe(false);
    expect(cronAuthorized(SECRET, SECRET)).toBe(false);
    expect(cronAuthorized(null, SECRET)).toBe(false);
    expect(cronAuthorized("", SECRET)).toBe(false);
  });
});

describe("readWeeklyConfig", () => {
  const env = { CRON_SECRET: SECRET, RESEND_API_KEY: "re_test_not_real", WEEKLY_FROM_EMAIL: "Club <weekly@example.com>", NEXT_PUBLIC_SITE_URL: "https://club.example.com/" };

  it("reads the secret, the mail settings and the site address", () => {
    expect(readWeeklyConfig(env)).toEqual({
      cronSecret: SECRET,
      mail: { apiKey: "re_test_not_real", from: "Club <weekly@example.com>" },
      siteUrl: "https://club.example.com",
      missing: [],
    });
  });

  it("a short or missing CRON_SECRET counts as missing (refused, never guessed)", () => {
    expect(readWeeklyConfig({ ...env, CRON_SECRET: "short" }).cronSecret).toBeNull();
    expect(readWeeklyConfig({ ...env, CRON_SECRET: undefined }).missing).toContain("CRON_SECRET");
  });

  it("names missing mail settings, and refuses a site address that is not https (except with the fake backend)", () => {
    const c = readWeeklyConfig({ ...env, RESEND_API_KEY: "", WEEKLY_FROM_EMAIL: " ", NEXT_PUBLIC_SITE_URL: "http://localhost:3000" });
    expect(c.mail).toBeNull();
    expect(c.siteUrl).toBeNull();
    expect(c.missing).toEqual(["RESEND_API_KEY", "WEEKLY_FROM_EMAIL", "NEXT_PUBLIC_SITE_URL"]);
    expect(readWeeklyConfig({ ...env, NEXT_PUBLIC_SITE_URL: "http://localhost:3000", PTC_BACKEND: "fake" }).siteUrl).toBe("http://localhost:3000");
    expect(readWeeklyConfig({ ...env, NEXT_PUBLIC_SITE_URL: "not a url" }).siteUrl).toBeNull();
  });
});

describe("handleWeeklyCron", () => {
  it("refuses with 503 when CRON_SECRET is not set, and never runs the job", async () => {
    const run = vi.fn(async () => RUN);
    const res = await handleWeeklyCron(request(`Bearer ${SECRET}`), { cronSecret: null }, run);
    expect(res.status).toBe(503);
    expect(run).not.toHaveBeenCalled();
  });

  it("refuses with 401 without the right secret, and never runs the job", async () => {
    const run = vi.fn(async () => RUN);
    for (const auth of [undefined, "Bearer wrong", `Basic ${SECRET}`]) {
      const res = await handleWeeklyCron(request(auth), { cronSecret: SECRET }, run);
      expect(res.status).toBe(401);
    }
    expect(run).not.toHaveBeenCalled();
  });

  it("runs the job with the right secret and answers with the outcome and counts only", async () => {
    const run = vi.fn(async () => RUN);
    const res = await handleWeeklyCron(request(`Bearer ${SECRET}`), { cronSecret: SECRET }, run);
    expect(run).toHaveBeenCalledTimes(1);
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(await res.json()).toEqual({ outcome: "ok", sent: 2, failed: 0, codes: [] });
  });

  it("then runs the guest emails in the same call and answers with both (guest switch and weekly switch are separate)", async () => {
    const order: string[] = [];
    const run = vi.fn(async () => (order.push("weekly"), { ...RUN, outcome: "off" as const, sent: 0 }));
    const guests = vi.fn(async () => (order.push("guests"), { outcome: "ok" as const, sent: 1, failed: 0, codes: [] }));
    const res = await handleWeeklyCron(request(`Bearer ${SECRET}`), { cronSecret: SECRET }, run, guests);
    expect(order).toEqual(["weekly", "guests"]);
    expect(await res.json()).toEqual({ outcome: "off", sent: 0, failed: 0, codes: [], guest: { outcome: "ok", sent: 1, failed: 0, codes: [] } });
  });

  it("a failing weekly job does not stop the guest emails, and the other way round", async () => {
    const guests = vi.fn(async () => ({ outcome: "ok" as const, sent: 1, failed: 0, codes: [] }));
    const res = await handleWeeklyCron(request(`Bearer ${SECRET}`), { cronSecret: SECRET }, async () => {
      throw new Error("down");
    }, guests);
    expect(guests).toHaveBeenCalledTimes(1);
    expect(res.status).toBe(500);
    const res2 = await handleWeeklyCron(request(`Bearer ${SECRET}`), { cronSecret: SECRET }, async () => RUN, async () => {
      throw new Error("priya.test@example.com");
    });
    expect(res2.status).toBe(200);
    const body = await res2.text();
    expect(JSON.parse(body)).toEqual({ outcome: "ok", sent: 2, failed: 0, codes: [], guest: { error: "failed" } });
    expect(body).not.toContain("@");
  });

  it("answers 500 when the job cannot start, with no detail", async () => {
    const res = await handleWeeklyCron(request(`Bearer ${SECRET}`), { cronSecret: SECRET }, async () => {
      throw new Error("asha.test@example.com");
    });
    expect(res.status).toBe(500);
    expect(await res.text()).not.toContain("@");
  });
});

describe("the schedule", () => {
  it("vercel.json runs the route once a day at 13:00 UTC, which is 6:30 PM India time", () => {
    const config = JSON.parse(readFileSync(join(process.cwd(), "vercel.json"), "utf8")) as { crons?: { path: string; schedule: string }[] };
    expect(config.crons?.filter((c) => c.path === "/api/cron/weekly")).toEqual([{ path: "/api/cron/weekly", schedule: "0 13 * * *" }]);
    const run = new Date(Date.UTC(2026, 11, 28, 13, 0));
    expect(new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Kolkata", hour: "numeric", minute: "2-digit" }).format(run)).toBe("6:30 PM");
  });
});
