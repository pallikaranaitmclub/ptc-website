import { expect, test } from "@playwright/test";

// AC2: no sideways scroll at 375px.
for (const path of ["/", "/preview/home-b"]) {
  test(`${path} has no horizontal scroll at 375px`, async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    const response = await page.goto(path);
    expect(response?.status()).toBe(200);
    await expect(page.locator("h1")).toHaveCount(1);
    const { scrollWidth, viewport } = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      viewport: window.innerWidth,
    }));
    expect(scrollWidth).toBeLessThanOrEqual(viewport);
  });
}

// AC3: the official logo, at least 72px wide, served from /brand/.
for (const width of [375, 1280]) {
  test(`header logo is at least 72px wide at ${width}px and comes from /brand/`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/");
    const logo = page.getByRole("banner").getByRole("img", { name: "Toastmasters International" });
    await expect(logo).toBeVisible();
    const box = await logo.boundingBox();
    expect(box?.width ?? 0).toBeGreaterThanOrEqual(72);
    const src = await logo.evaluate((img) => (img as HTMLImageElement).currentSrc || (img as HTMLImageElement).src);
    expect(new URL(src).pathname).toMatch(/^\/brand\//);
  });
}

test("mobile menu opens, closes and is keyboard reachable", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto("/");
  const button = page.getByRole("button", { name: /menu/i });
  await expect(button).toHaveAttribute("aria-expanded", "false");
  const nav = page.getByRole("navigation", { name: "Main" });
  await expect(nav.getByRole("link", { name: "Guestbook" })).toBeHidden();
  await button.click();
  await expect(button).toHaveAttribute("aria-expanded", "true");
  await expect(nav.getByRole("link", { name: "Guestbook" })).toBeVisible();
  await expect(nav.getByRole("link", { name: /100th/ })).toHaveAttribute("href", "/100");
  await page.keyboard.press("Escape");
  await expect(button).toHaveAttribute("aria-expanded", "false");
  await expect(button).toBeFocused();
});

test("desktop nav shows every link", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/");
  const nav = page.getByRole("navigation", { name: "Main" });
  for (const [name, href] of [
    ["Home", "/"],
    ["100th Milestone Meeting", "/100"],
    ["Visit", "/visit"],
    ["Guestbook", "/guestbook"],
    ["Contact", "/contact"],
  ]) {
    await expect(nav.getByRole("link", { name, exact: true })).toHaveAttribute("href", href);
  }
});

test("skip link moves focus to the main content", async ({ page }) => {
  await page.goto("/");
  await page.keyboard.press("Tab");
  const skip = page.getByRole("link", { name: "Skip to main content" });
  await expect(skip).toBeFocused();
  await skip.press("Enter");
  await expect(page.locator("main")).toBeFocused();
});

test("preview B is kept out of search", async ({ page }) => {
  const response = await page.goto("/preview/home-b");
  expect(response?.status()).toBe(200);
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);
});
