import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { FOOTER_STATEMENT_1, FOOTER_STATEMENT_2 } from "../src/content/brand";
import { T_BEFORE } from "./celebration-seed";
import { pinBrowserClock } from "./forms-helpers";

const SITE = "http://localhost:3000";
const PAGES = ["/visit", "/contact", "/privacy"] as const;

for (const path of PAGES) {
  test(`F10 ${path} has no horizontal scroll at 375px and shows both footer statements`, async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    // /visit lists the coming Sundays from the browser's clock; pin it to the servers' clock.
    await pinBrowserClock(page, T_BEFORE);
    const response = await page.goto(path);
    expect(response?.status()).toBe(200);
    const { scrollWidth, viewport } = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      viewport: window.innerWidth,
    }));
    expect(scrollWidth).toBeLessThanOrEqual(viewport);
    const footer = (await page.getByRole("contentinfo").innerText()).replace(/\s+/g, " ");
    expect(footer).toContain(FOOTER_STATEMENT_1);
    expect(footer).toContain(FOOTER_STATEMENT_2);
  });
}

test("F11 each page has a unique title, description, canonical and og:image", async ({ page }) => {
  const seen = { titles: new Set<string>(), descriptions: new Set<string>() };
  for (const path of PAGES) {
    await page.goto(path);
    const meta = (sel: string) => page.locator(sel).first().getAttribute("content");
    const title = await page.title();
    const description = (await meta('meta[name="description"]')) ?? "";
    expect(title.length).toBeGreaterThan(10);
    expect(description.length).toBeGreaterThan(50);
    seen.titles.add(title);
    seen.descriptions.add(description);
    expect(await page.locator('link[rel="canonical"]').getAttribute("href")).toBe(`${SITE}${path}`);
    expect(await meta('meta[property="og:url"]')).toBe(`${SITE}${path}`);
    expect(await meta('meta[property="og:title"]')).toBeTruthy();
    expect(await meta('meta[property="og:image"]')).toMatch(new RegExp(`^${SITE}/opengraph-image`));
  }
  expect(seen.titles.size).toBe(PAGES.length);
  expect(seen.descriptions.size).toBe(PAGES.length);
});

test("F11 /visit speaks to people searching for the club", async ({ page }) => {
  await page.goto("/visit");
  const text = `${await page.title()} ${await page.locator('meta[name="description"]').getAttribute("content")}`;
  expect(text).toContain("Toastmasters Pallikaranai");
  expect(text).toMatch(/public speaking club (in )?Chennai/i);
});

test("F11 sitemap lists the three pages", async ({ request }) => {
  const xml = await (await request.get("/sitemap.xml")).text();
  for (const path of PAGES) expect(xml).toContain(`<loc>${SITE}${path}</loc>`);
});

test("F9 /privacy has one H1, the retention periods and no serious axe violations", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto("/privacy");
  await expect(page.locator("h1")).toHaveCount(1);
  const text = (await page.getByRole("main").innerText()).replace(/\s+/g, " ");
  for (const s of ["12 months", "3 months after the meeting", "24 months", "Cloudflare Turnstile", "TM Guru R", "+91 91599 81834", "Club President"]) {
    expect(text).toContain(s);
  }
  // Round 1, fix 5: the unconfirmed hosting line and its badge are gone.
  expect(text).not.toContain("Mumbai");
  expect(text).not.toContain("To be confirmed by the club");
  expect(text).toContain("The Club President is the publisher.");
  // Visitor stats: the paragraph approved word for word.
  expect(text).toContain(
    "We count visits to this site to see which pages help guests. We record the page, the site that sent you, your device type and country. We do not use cookies and never store your IP address. Visit counts are kept for 13 months.",
  );
  expect(text.split(" ").length).toBeLessThan(560); // page copy under 500 words plus headings
  const results = await new AxeBuilder({ page }).analyze();
  const bad = results.violations.filter((v) => v.impact === "serious" || v.impact === "critical");
  expect(bad.map((v) => v.id)).toEqual([]);
});

test("forms load Turnstile only on pages with a form", async ({ page }) => {
  const seen: string[] = [];
  page.on("request", (r) => {
    if (r.url().includes("challenges.cloudflare.com")) seen.push(r.url());
  });
  await page.goto("/privacy");
  await page.goto("/");
  await page.waitForLoadState("networkidle");
  expect(seen).toEqual([]);
});
