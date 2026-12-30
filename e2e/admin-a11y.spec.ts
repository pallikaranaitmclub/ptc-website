import { expect, test } from "@playwright/test";
import { FAKE_ADMIN } from "../src/lib/admin/fake-users";
import { ADMIN_URL } from "./admin-seed";
import { FOOTER_STATEMENT_1, FOOTER_STATEMENT_2 } from "../src/content/brand";
import { hasSidewaysScroll, seriousAxe, signIn } from "./admin-helpers";

test.use({ baseURL: ADMIN_URL });

const SIGNED_IN = [
  "/admin",
  "/admin/guests",
  "/admin/messages",
  "/admin/guestbook",
  "/admin/guestbook?tab=approved",
  "/admin/meetings",
  "/admin/meetings/new",
  "/admin/meetings/00000000-0000-4000-8000-000000000100",
  "/admin/people",
  "/admin/people/new",
  "/admin/settings",
  "/admin/team",
  // Wave 2
  "/admin/meetings/ad5eed00-0000-4000-8000-000000000050",
  "/admin/awards",
  "/admin/awards/new",
  "/admin/awards/ad5eed00-0000-4000-8000-000000000051",
  "/admin/journey",
  "/admin/journey/new",
  "/admin/journey/ad5eed00-0000-4000-8000-000000000052",
  "/admin/faqs",
  "/admin/faqs/new",
  "/admin/faqs/ad5eed00-0000-4000-8000-000000000053",
  "/admin/resources",
  "/admin/resources/new",
  "/admin/testimonials",
  "/admin/testimonials/new",
  "/admin/testimonials/ad5eed00-0000-4000-8000-000000000054",
  "/admin/excom",
  "/admin/excom/new",
  "/admin/excom/ad5eed00-0000-4000-8000-000000000055",
];

test.describe("A12 admin screens at 375px", () => {
  test.use({ hasTouch: true });
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
  });

  test("sign-in pages: no serious or critical axe violations, no sideways scroll, one H1", async ({ page }) => {
    for (const path of ["/admin/login", "/admin/forgot", "/admin/reset"]) {
      await page.goto(path);
      await expect(page.locator("h1")).toHaveCount(1);
      expect(await seriousAxe(page), path).toEqual([]);
      expect(await hasSidewaysScroll(page), path).toBe(false);
    }
  });

  test("every admin screen: no serious or critical axe violations, no sideways scroll, one H1", async ({ page }) => {
    await signIn(page, FAKE_ADMIN);
    for (const path of SIGNED_IN) {
      await page.goto(path);
      await expect(page.locator("h1")).toHaveCount(1);
      expect(await seriousAxe(page), path).toEqual([]);
      expect(await hasSidewaysScroll(page), path).toBe(false);
    }
  });

  test("admin pages have their own header: exactly one menu button, no public site menu, the footer statements", async ({ page }) => {
    for (const path of ["/admin/login", "/admin/forgot"]) {
      await page.goto(path);
      await expect(page.getByRole("button", { name: /menu/i })).toHaveCount(0);
      await expect(page.getByRole("navigation", { name: "Main" })).toHaveCount(0);
      await expect(page.getByRole("banner").getByRole("link", { name: "View website" })).toBeVisible();
    }
    await signIn(page, FAKE_ADMIN);
    for (const path of ["/admin", "/admin/meetings/00000000-0000-4000-8000-000000000100", "/admin/team"]) {
      await page.goto(path);
      await expect(page.getByRole("button", { name: /menu/i })).toHaveCount(1);
      await expect(page.getByRole("button", { name: /menu/i })).toHaveAccessibleName("Admin menu");
      await expect(page.getByRole("navigation", { name: "Main" })).toHaveCount(0);
      const banner = page.getByRole("banner");
      await expect(banner.getByText("Club admin", { exact: true })).toBeVisible();
      await expect(banner.getByRole("img")).toHaveCount(1);
      const footer = (await page.getByRole("contentinfo").innerText()).replace(/\s+/g, " ");
      expect(footer).toContain(FOOTER_STATEMENT_1);
      expect(footer).toContain(FOOTER_STATEMENT_2);
      expect(await seriousAxe(page), path).toEqual([]);
    }
    // View website and Sign out sit in the admin menu on a phone
    await page.getByRole("button", { name: "Admin menu" }).tap();
    await expect(page.getByRole("navigation", { name: "Admin" }).getByRole("link", { name: "View website" })).toHaveAttribute("href", "/");
    await expect(page.getByRole("navigation", { name: "Admin" }).getByRole("button", { name: "Sign out" })).toBeVisible();
  });

  test("the admin menu folds behind one button on a phone", async ({ page }) => {
    await signIn(page, FAKE_ADMIN);
    const nav = page.getByRole("navigation", { name: "Admin" });
    await expect(nav.getByRole("link", { name: "Meetings" })).toBeHidden();
    await nav.getByRole("button", { name: "Admin menu" }).tap();
    await nav.getByRole("link", { name: "Meetings" }).tap();
    await expect(page.getByRole("heading", { level: 1, name: "Meetings" })).toBeVisible();
    expect(await seriousAxe(page)).toEqual([]);
  });

  for (const size of [
    { width: 360, height: 780 },
    { width: 375, height: 667 },
    { width: 780, height: 360 },
  ]) {
    test(`the open admin menu scrolls by itself to its last item at ${size.width}x${size.height}`, async ({ page }) => {
      await signIn(page, FAKE_ADMIN);
      await page.setViewportSize(size);
      const nav = page.getByRole("navigation", { name: "Admin" });
      const button = nav.getByRole("button", { name: "Admin menu" });
      await button.tap();
      const panel = page.locator(`[id="${await button.getAttribute("aria-controls")}"]`);
      const box = (await panel.boundingBox())!;
      expect(box.y + box.height).toBeLessThanOrEqual(size.height + 1);
      expect(await panel.evaluate((el) => el.scrollHeight > el.clientHeight)).toBe(true);
      // A swipe over the menu moves the menu and leaves the page behind it alone.
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await page.mouse.wheel(0, 5000);
      await expect(nav.getByRole("button", { name: "Sign out" })).toBeInViewport({ ratio: 1 });
      expect(await page.evaluate(() => window.scrollY)).toBe(0);
      await nav.getByRole("link", { name: "People", exact: true }).tap();
      await expect(page.getByRole("heading", { level: 1, name: "People" })).toBeVisible();
    });
  }
});
