import { expect, test, type Page } from "@playwright/test";
import { FAKE_ADMIN } from "../src/lib/admin/fake-users";
import { ADMIN_URL, SEED_VISITS } from "./admin-seed";
import { hasSidewaysScroll, seriousAxe, signIn, tileCount } from "./admin-helpers";
import { readStore, useUniqueIp } from "./forms-helpers";

/**
 * Visitor stats: the page view beacon on the public site (port 3100, fake
 * store) and the admin screen /admin/visitors (admin server, seeded visits).
 */

const beacon = (page: Page) => page.waitForResponse((r) => r.url().endsWith("/api/visit") && r.request().method() === "POST");
const campaign = () => `e2e-${Math.random().toString(36).slice(2, 10)}`;

test.describe("the page view beacon", () => {
  test("V1 a public page view writes one row, a click inside the site another; no IP is stored (AC1, AC3)", async ({ page }) => {
    const ip = await useUniqueIp(page);
    const c = campaign();
    const first = beacon(page);
    await page.goto(`/visit?utm_source=whatsapp&utm_medium=social&utm_campaign=${c}`);
    expect((await first).status()).toBe(204);
    await expect.poll(() => readStore().site_visits.filter((v) => v.utm_campaign === c)).toHaveLength(1);
    const row = readStore().site_visits.find((v) => v.utm_campaign === c)!;
    expect(row).toMatchObject({ kind: "view", path: "/visit", source: "whatsapp", utm_source: "whatsapp", utm_medium: "social", device: "desktop" });

    const second = beacon(page);
    await page.getByRole("contentinfo").getByRole("link", { name: "Privacy" }).click();
    await page.waitForURL("**/privacy");
    await second;
    await expect.poll(() => readStore().site_visits.filter((v) => v.visitor_code === row.visitor_code && v.path === "/privacy")).toHaveLength(1);
    const inside = readStore().site_visits.find((v) => v.visitor_code === row.visitor_code && v.path === "/privacy")!;
    expect(inside.source).toBeNull();
    expect(JSON.stringify(readStore())).not.toContain(ip);
  });

  test("V2 admin pages, Global Privacy Control and Do Not Track send nothing (AC1, AC2)", async ({ page, browser }) => {
    const sent: string[] = [];
    page.on("request", (r) => {
      if (r.url().endsWith("/api/visit")) sent.push(r.url());
    });
    await page.goto("/admin/login");
    await page.waitForLoadState("networkidle");
    expect(sent).toEqual([]);

    for (const init of [
      () => Object.defineProperty(Navigator.prototype, "globalPrivacyControl", { get: () => true }),
      () => Object.defineProperty(Navigator.prototype, "doNotTrack", { get: () => "1" }),
    ]) {
      const context = await browser.newContext();
      const p = await context.newPage();
      await p.addInitScript(init);
      const seen: string[] = [];
      p.on("request", (r) => {
        if (r.url().endsWith("/api/visit")) seen.push(r.url());
      });
      await p.goto("/visit");
      await p.waitForLoadState("networkidle");
      expect(seen).toEqual([]);
      await context.close();
    }
  });

  test("V7 the not-found page sends nothing: an unknown path or an unknown meeting is not a page view", async ({ page }) => {
    const sent: string[] = [];
    page.on("request", (r) => {
      if (r.url().endsWith("/api/visit")) sent.push(r.url());
    });
    for (const path of ["/wp-login.php", "/meetings/99999"]) {
      const response = await page.goto(path);
      expect(response?.status(), path).toBe(404);
      await expect(page.getByRole("heading", { level: 1, name: /can.t find that page/ })).toBeVisible();
      // The not-found page keeps a request open, so never "networkidle": give the beacon time to fire after load.
      await page.waitForLoadState("load");
      await page.waitForTimeout(1500);
    }
    expect(sent).toEqual([]);
    // A real page after it is still counted.
    const next = beacon(page);
    await page.goto("/privacy");
    expect((await next).status()).toBe(204);
  });

    test("V3 a failing beacon never breaks the page (AC9)", async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.route("**/api/visit", (route) => route.abort("failed"));
    await page.goto("/visit");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await page.getByRole("contentinfo").getByRole("link", { name: "Privacy" }).click();
    await expect(page.getByRole("heading", { level: 1, name: /privacy/i })).toBeVisible();
    expect(errors).toEqual([]);
  });
});

test.describe("the admin screen", () => {
  test.use({ baseURL: ADMIN_URL });

  test("V4 signed out, /admin/visitors goes to the login page (AC7)", async ({ page }) => {
    await page.goto("/admin/visitors");
    await expect(page).toHaveURL(/\/admin\/login$/);
  });

  test("V5 the dashboard tile leads to tiles, chart and tables for each range (AC7)", async ({ page }) => {
    await signIn(page, FAKE_ADMIN);
    expect(await tileCount(page, "visitors-week")).toBeGreaterThanOrEqual(1);
    await page.getByTestId("visitors-week").click();
    await expect(page.getByRole("heading", { level: 1, name: "Visitors" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Last 30 days" })).toHaveAttribute("aria-current", "page");

    for (const label of ["Last 7 days", "Last 30 days", "Last 90 days", "Last 12 months"]) {
      await page.getByRole("link", { name: label }).click();
      await expect(page.getByRole("link", { name: label })).toHaveAttribute("aria-current", "page");
      for (const id of ["tile-views", "tile-uniques", "tile-conversions", "tile-rate"]) await expect(page.getByTestId(id)).toBeVisible();
      await expect(page.getByRole("img", { name: /Page views per day/ })).toBeVisible();
      for (const id of ["top-pages", "top-sources", "top-campaigns", "top-devices", "top-countries"]) await expect(page.getByTestId(id)).toBeVisible();
      await expect(page.getByTestId("top-campaigns")).toContainText(SEED_VISITS.campaign);
      await expect(page.getByTestId("top-sources")).toContainText("WhatsApp");
      await expect(page.getByTestId("top-countries")).toContainText("India");
      // The old seeded view is the only one from the United Arab Emirates (other tests' views have no country here).
      const old = page.getByTestId("top-countries").getByText("United Arab Emirates");
      if (label === "Last 90 days" || label === "Last 12 months") await expect(old).toBeVisible();
      else await expect(old).toHaveCount(0);
    }
  });

  test("V6 fits a 375px phone and has no serious axe problems", async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await signIn(page, FAKE_ADMIN);
    await page.goto("/admin/visitors?range=90d");
    await expect(page.getByTestId("tile-views")).toBeVisible();
    expect(await hasSidewaysScroll(page)).toBe(false);
    expect(await seriousAxe(page)).toEqual([]);
  });
});
