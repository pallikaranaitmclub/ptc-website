import { expect, test, type Page } from "@playwright/test";

/** Home quick links (after the hero and the Next meeting card) and the links to Toastmasters and District 229 pages. */

const TILES = [
  ["Visit as a guest", "/visit"],
  ["100th Milestone Meeting", "/100"],
  ["Meetings", "/meetings"],
  ["Gallery", "/gallery"],
  ["New to Toastmasters", "/new-to-toastmasters"],
  ["Contact", "/contact"],
] as const;

const quickLinks = (page: Page) => page.getByRole("region", { name: "Where would you like to go next?" });

test.describe("home quick links", () => {
  test("QL1 six tiles in order, each a link with an icon, a title and a short line, after the Next meeting card", async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto("/");
    const section = quickLinks(page);
    const links = section.getByRole("link");
    await expect(links).toHaveCount(6);
    for (const [i, [title, href]] of TILES.entries()) {
      const link = links.nth(i);
      await expect(link).toHaveAttribute("href", href);
      await expect(link).toContainText(title);
      // An inline SVG icon, hidden from screen readers, and no emoji.
      await expect(link.locator('svg[aria-hidden="true"]')).toHaveCount(1);
      const text = await link.innerText();
      expect(text.split("\n").filter((l) => l.trim()).length, title).toBe(2);
      expect(text).not.toMatch(/\p{Extended_Pictographic}/u);
      // 48px or more to tap.
      expect((await link.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(48);
    }
    // After the Next meeting card.
    const order = await page.evaluate(() => {
      const card = document.getElementById("next-meeting-title");
      const tiles = document.getElementById("quick-links-title");
      return card && tiles ? card.compareDocumentPosition(tiles) & Node.DOCUMENT_POSITION_FOLLOWING : 0;
    });
    expect(order).toBeTruthy();
  });

  test("QL2 two columns on a phone, three on a desktop, and no sideways scroll", async ({ page }) => {
    for (const [width, columns] of [
      [375, 2],
      [1280, 3],
    ] as const) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto("/");
      const tops = await quickLinks(page)
        .getByRole("listitem")
        .evaluateAll((items) => items.map((li) => Math.round(li.getBoundingClientRect().top)));
      expect(tops.filter((t) => t === tops[0]).length, `${width}px`).toBe(columns);
      const { scrollWidth, viewport } = await page.evaluate(() => ({ scrollWidth: document.documentElement.scrollWidth, viewport: window.innerWidth }));
      expect(scrollWidth).toBeLessThanOrEqual(viewport);
    }
  });

  test("QL3 a tile shows the focus ring when reached with the keyboard", async ({ page }) => {
    await page.goto("/");
    const first = quickLinks(page).getByRole("link").first();
    await first.focus();
    await page.keyboard.press("Shift+Tab");
    await page.keyboard.press("Tab");
    await expect(first).toBeFocused();
    const outline = await first.evaluate((el) => {
      const s = getComputedStyle(el);
      return { style: s.outlineStyle, width: s.outlineWidth };
    });
    expect(outline).toEqual({ style: "solid", width: "3px" });
  });

  test("QL4 no President's message without one set (no placeholder)", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("region", { name: "A message from our President" })).toHaveCount(0);
    await expect(page.getByRole("main")).not.toContainText("message from our President");
  });
});

test.describe("links to Toastmasters International and District 229 pages", () => {
  test("LK1 /new-to-toastmasters links About Pathways and the Toastmasters video library, in the same tab", async ({ page }) => {
    await page.goto("/new-to-toastmasters");
    const main = page.getByRole("main");
    for (const [name, href] of [
      ["About Pathways", "https://www.toastmasters.org/education/pathways"],
      ["Toastmasters video library", "https://www.toastmasters.org/resources/video-library"],
    ]) {
      const link = main.getByRole("link", { name, exact: true });
      await expect(link).toHaveAttribute("href", href);
      expect(await link.getAttribute("target")).toBeNull();
    }
  });

  test("LK2 /meetings links District 229 events, in the same tab", async ({ page }) => {
    await page.goto("/meetings");
    const link = page.getByRole("main").getByRole("link", { name: "District 229 events", exact: true });
    await expect(link).toHaveAttribute("href", "https://district229.org/events");
    expect(await link.getAttribute("target")).toBeNull();
  });
});
