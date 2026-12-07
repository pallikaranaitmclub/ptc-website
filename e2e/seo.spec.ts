import { expect, test } from "@playwright/test";

const SITE = "http://localhost:3000";

// AC8: search and sharing metadata.
test("home has title, description, canonical, Open Graph and JSON-LD", async ({ page }) => {
  await page.goto("/");
  await expect(page).toHaveTitle(/Toastmasters Pallikaranai/);
  const meta = (sel: string) => page.locator(sel).first().getAttribute("content");
  expect(await meta('meta[name="description"]')).toMatch(/public speaking club (in )?Chennai/i);
  expect(await page.locator('link[rel="canonical"]').getAttribute("href")).toMatch(/^http:\/\/localhost:3000\/?$/);
  expect(await meta('meta[property="og:title"]')).toBeTruthy();
  expect(await meta('meta[property="og:description"]')).toBeTruthy();
  const ogImage = await meta('meta[property="og:image"]');
  expect(ogImage).toMatch(new RegExp(`^${SITE}/`));
  expect(await meta('meta[property="og:image:width"]')).toBe("1200");
  expect(await meta('meta[property="og:image:height"]')).toBe("630");
  expect(await meta('meta[name="twitter:card"]')).toBe("summary_large_image");

  const ld = await page.locator('script[type="application/ld+json"]').allTextContents();
  const org = ld.map((s) => JSON.parse(s)).find((d) => d["@type"] === "Organization");
  expect(org).toBeTruthy();
  expect(org.name).toBe("Pallikaranai Toastmasters Club");
  expect(org.url).toMatch(/^http:\/\/localhost:3000\/?$/);
  expect(org.address.streetAddress).toContain("9-29, 5th Cross Street");
  expect(org.address.postalCode).toBe("600100");
  expect(JSON.stringify(org)).toContain("Sunday");
});

test("share image is a 1200x630 PNG", async ({ page, request }) => {
  await page.goto("/");
  const ogImage = (await page.locator('meta[property="og:image"]').first().getAttribute("content")) ?? "";
  const res = await request.get(new URL(ogImage).pathname + new URL(ogImage).search);
  expect(res.status()).toBe(200);
  expect(res.headers()["content-type"]).toBe("image/png");
  const buf = await res.body();
  expect(buf.readUInt32BE(16)).toBe(1200);
  expect(buf.readUInt32BE(20)).toBe(630);
});

test("sitemap lists home and not the preview", async ({ request }) => {
  const res = await request.get("/sitemap.xml");
  expect(res.status()).toBe(200);
  const xml = await res.text();
  expect(xml).toMatch(/<loc>http:\/\/localhost:3000\/?<\/loc>/);
  expect(xml).not.toContain("/preview");
  expect(xml).toContain("<loc>http://localhost:3000/gallery</loc>");
  expect(xml).toContain("<loc>http://localhost:3000/newsletter</loc>");
});

test("robots.txt exists and points to the sitemap", async ({ request }) => {
  const res = await request.get("/robots.txt");
  expect(res.status()).toBe(200);
  expect(await res.text()).toContain(`Sitemap: ${SITE}/sitemap.xml`);
});
