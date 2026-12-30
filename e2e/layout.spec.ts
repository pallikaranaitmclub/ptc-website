import { expect, test } from "@playwright/test";

// AC2: no sideways scroll at 375px.
for (const path of ["/"]) {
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
  await expect(nav.getByRole("link", { name: "Meetings" })).toBeHidden();
  await button.click();
  await expect(button).toHaveAttribute("aria-expanded", "true");
  // a short menu: four primary links, the rest under "More"
  await expect(nav.getByRole("link", { name: "Meetings" })).toBeVisible();
  await expect(nav.getByRole("link", { name: "Member login" })).toHaveAttribute("href", "/members/login");
  await expect(nav.getByRole("link", { name: /100th/ })).toHaveCount(0);
  await expect(nav.getByRole("link", { name: "Guestbook" })).toBeHidden();
  await nav.getByText("More", { exact: true }).click();
  await expect(nav.getByRole("link", { name: "Guestbook" })).toBeVisible();
  await expect(nav.getByRole("link", { name: "Wall of Fame" })).toHaveAttribute("href", "/wall-of-fame");
  await page.keyboard.press("Escape");
  await expect(button).toHaveAttribute("aria-expanded", "false");
  await expect(button).toBeFocused();
});

test("on a small phone the open menu scrolls by itself to the last page under More", async ({ page }) => {
  const height = 568;
  await page.setViewportSize({ width: 375, height });
  await page.goto("/");
  const button = page.getByRole("button", { name: /menu/i });
  await button.click();
  const nav = page.getByRole("navigation", { name: "Main" });
  await nav.getByText("More", { exact: true }).click();
  const panel = page.locator(`[id="${await button.getAttribute("aria-controls")}"]`);
  const box = (await panel.boundingBox())!;
  expect(box.y + box.height).toBeLessThanOrEqual(height + 1);
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.wheel(0, 5000);
  await expect(nav.getByRole("link", { name: "Contact", exact: true })).toBeInViewport({ ratio: 1 });
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
});

test("desktop nav shows the primary links and every other page under More", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/");
  const nav = page.getByRole("navigation", { name: "Main" });
  for (const [name, href] of [
    ["Home", "/"],
    ["Visit", "/visit"],
    ["Meetings", "/meetings"],
    ["Member login", "/members/login"],
  ]) {
    await expect(nav.getByRole("link", { name, exact: true })).toHaveAttribute("href", href);
  }
  await expect(nav.locator('a[href="/100"]')).toHaveCount(0);
  await nav.getByText("More", { exact: true }).click();
  for (const [name, href] of [
    ["New to Toastmasters", "/new-to-toastmasters"],
    ["Table Topics practice", "/table-topics"],
    ["Our journey", "/journey"],
    ["Wall of Fame", "/wall-of-fame"],
    ["What members say", "/testimonials"],
    ["Our ExCom", "/excom"],
    ["Photo gallery", "/gallery"],
    ["Newsletter", "/newsletter"],
    ["Guestbook", "/guestbook"],
    ["Contact", "/contact"],
  ]) {
    await expect(nav.getByRole("link", { name, exact: true })).toHaveAttribute("href", href);
  }
});

test("the footer links every club page", async ({ page }) => {
  await page.goto("/");
  const pages = page.getByRole("contentinfo").getByRole("list", { name: "Club pages" });
  for (const href of ["/100", "/visit", "/meetings", "/journey", "/wall-of-fame", "/testimonials", "/excom", "/new-to-toastmasters", "/table-topics", "/gallery", "/newsletter"]) {
    await expect(pages.locator(`a[href="${href}"]`)).toHaveCount(1);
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


test.describe("R4 the desktop More menu closes like a menu should", () => {
  test.use({ viewport: { width: 1280, height: 800 } });

  const more = (page: import("@playwright/test").Page) => page.getByRole("navigation", { name: "Main" }).locator("details");

  test("Escape closes it and returns focus to More", async ({ page }) => {
    await page.goto("/");
    const summary = more(page).locator("summary");
    await summary.click();
    await expect(more(page)).toHaveAttribute("open", "");
    await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Our journey" }).focus();
    await page.keyboard.press("Escape");
    await expect(more(page)).not.toHaveAttribute("open", "");
    await expect(summary).toBeFocused();
  });

  test("opened before the page has finished loading, it still closes with Escape", async ({ page }) => {
    // Hold the page's scripts until More is open, as on a slow phone connection.
    let release = () => {};
    const held = new Promise<void>((r) => (release = r));
    await page.route(/\/_next\/static\/chunks\/.+\.js$/, async (route) => {
      await held;
      await route.continue();
    });
    await page.goto("/", { waitUntil: "domcontentloaded" });
    const summary = more(page).locator("summary");
    await summary.click();
    await expect(more(page)).toHaveAttribute("open", "");
    release();
    await page.waitForLoadState("networkidle");
    await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Our journey" }).focus();
    await page.keyboard.press("Escape");
    await expect(more(page)).not.toHaveAttribute("open", "");
    await expect(summary).toBeFocused();
  });

  test("a click outside closes it", async ({ page }) => {
    await page.goto("/");
    await more(page).locator("summary").click();
    await expect(more(page)).toHaveAttribute("open", "");
    await page.locator("main h1").click();
    await expect(more(page)).not.toHaveAttribute("open", "");
  });

  test("moving focus out of it closes it", async ({ page }) => {
    await page.goto("/");
    await more(page).locator("summary").click();
    await expect(more(page)).toHaveAttribute("open", "");
    const links = more(page).getByRole("link");
    await links.last().focus();
    await page.keyboard.press("Tab");
    await expect(more(page)).not.toHaveAttribute("open", "");
  });
});

// The top loading bar shows while a slow link opens another page, then goes; nothing on the page moves.
test("a slow page change shows the top loading bar, then hides it", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/");
  await page.route(/[?&]_rsc=/, async (route) => {
    await new Promise((r) => setTimeout(r, 1500));
    await route.continue();
  });
  const bar = page.getByRole("progressbar", { name: "Loading the page" });
  await expect(bar).toHaveCount(0);
  const headingBox = await page.locator("h1:visible").boundingBox();
  await page.getByRole("banner").getByRole("link", { name: "Meetings", exact: true }).click();
  await expect(bar).toBeVisible();
  expect(await page.locator("h1:visible").boundingBox()).toEqual(headingBox);
  await expect(page).toHaveURL(/\/meetings$/);
  await expect(bar).toHaveCount(0);
});

test("a link to the page already open never shows the loading bar", async ({ page }) => {
  await page.goto("/");
  // The first banner link is the logo, which points at "/".
  await page.getByRole("banner").getByRole("link").first().click();
  await page.waitForTimeout(400);
  await expect(page.getByRole("progressbar", { name: "Loading the page" })).toHaveCount(0);
});

// Footer "Useful links": every link starts on the same left edge and
// "Toastmasters International" stays on one line, at tablet and desktop widths.
for (const width of [768, 1024, 1440]) {
  test(`footer useful links line up on the left and do not wrap at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/");
    const list = page.getByRole("contentinfo").getByRole("list", { name: "Useful links" });
    const links = list.getByRole("link");
    const lefts = await links.evaluateAll((els) => els.map((el) => Math.round(el.getBoundingClientRect().left)));
    expect(lefts.length).toBeGreaterThan(2);
    expect(new Set(lefts).size).toBe(1);
    const ti = list.getByRole("link", { name: "Toastmasters International" });
    const lines = await ti.evaluate((el) => {
      const range = document.createRange();
      range.selectNodeContents(el);
      return new Set([...range.getClientRects()].map((r) => Math.round(r.top))).size;
    });
    expect(lines).toBe(1);
    const district = list.getByRole("link", { name: "District 229" });
    await expect(district).toHaveAttribute("href", "https://district229.org/");
    const { scrollWidth, viewport } = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      viewport: window.innerWidth,
    }));
    expect(scrollWidth).toBeLessThanOrEqual(viewport);
  });
}
