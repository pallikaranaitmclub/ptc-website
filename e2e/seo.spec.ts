import { expect, test } from "@playwright/test";

const SITE = "http://localhost:3000";

// AC8: search and sharing metadata.
test("home has title, description, canonical, Open Graph and JSON-LD", async ({ page }) => {
  await page.goto("/");
  await expect(page).toHaveTitle(/^Public Speaking Club in Chennai \| Pallikaranai Toastmasters Club$/);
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
  expect(org["@id"]).toBe("http://localhost:3000/#organization");
  expect(org.address.addressRegion).toBe("Tamil Nadu");
  const site = ld.map((s) => JSON.parse(s)).find((d) => d["@type"] === "WebSite");
  expect(site?.publisher).toEqual({ "@id": "http://localhost:3000/#organization" });
});

test("visit and contact name Chennai and carry the club's Organization", async ({ page }) => {
  for (const path of ["/visit", "/contact"]) {
    await page.goto(path);
    await expect(page).toHaveTitle(/Chennai/);
    const ld = await page.locator('script[type="application/ld+json"]').allTextContents();
    expect(ld.map((s) => JSON.parse(s)).some((d) => d["@id"] === "http://localhost:3000/#organization"), path).toBe(true);
  }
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

test("llms.txt summarises the club for answer engines", async ({ request }) => {
  const res = await request.get("/llms.txt");
  expect(res.status()).toBe(200);
  expect(res.headers()["content-type"]).toContain("text/plain");
  const text = await res.text();
  expect(text.startsWith("# Pallikaranai Toastmasters Club")).toBe(true);
  expect(text).toContain("public speaking and leadership club in Pallikaranai, Chennai");
  expect(text).toContain("http://localhost:3000/visit");
});

test("the favicon is a brand-colour symbol, never the logo", async ({ page, request }) => {
  await page.goto("/");
  const href = await page.locator('link[rel="icon"][type="image/svg+xml"]').getAttribute("href");
  expect(href).toBeTruthy();
  const svg = await (await request.get(href!)).text();
  expect(svg).toContain('fill="#004165"');
  expect(svg).toContain('fill="#F2DF74"');
  // drawn shapes only: no embedded picture (the logo) and no lettering
  expect(svg).not.toMatch(/<image|<text|base64/);
  expect((await request.get("/favicon.ico")).status()).toBe(200);
});
