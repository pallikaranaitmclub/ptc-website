import { expect, test } from "@playwright/test";
import { FAKE_ADMIN } from "../src/lib/admin/fake-users";
import { ADMIN_URL } from "./admin-seed";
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

  test("the admin menu folds behind one button on a phone", async ({ page }) => {
    await signIn(page, FAKE_ADMIN);
    const nav = page.getByRole("navigation", { name: "Admin" });
    await expect(nav.getByRole("link", { name: "Meetings" })).toBeHidden();
    await nav.getByRole("button", { name: "Admin menu" }).tap();
    await nav.getByRole("link", { name: "Meetings" }).tap();
    await expect(page.getByRole("heading", { level: 1, name: "Meetings" })).toBeVisible();
    expect(await seriousAxe(page)).toEqual([]);
  });
});
