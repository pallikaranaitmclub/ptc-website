import { expect, test } from "@playwright/test";
import { FAKE_ADMIN } from "../src/lib/admin/fake-users";
import { hasSidewaysScroll, seriousAxe, signIn } from "./admin-helpers";
import { DAY_URL, SEED_DAY } from "./meeting-day-seed";

/** The member role report on the meeting-day server (clock at 2 Dec 2026): meetings #129 and #130 have roles. */
test.use({ baseURL: DAY_URL, viewport: { width: 375, height: 812 } });

test("an admin sees roles per member and who took none", async ({ page }) => {
  await signIn(page, FAKE_ADMIN);
  await page.goto("/admin/role-report");
  await expect(page.getByRole("heading", { level: 1, name: "Role report" })).toBeVisible();
  await expect(page.getByTestId("role-coverage")).toContainText("roles known for 2 of 2 meetings");
  const row = page.getByTestId("role-counts").getByRole("row").filter({ hasText: SEED_DAY.speaker.name });
  await expect(row.getByRole("cell")).toHaveText(["2", "2"]);
  await expect(row).toContainText("2 speeches");
  await expect(page.getByTestId("without-role")).toContainText(SEED_DAY.idle.name);
  await expect(page.getByTestId("without-role")).not.toContainText(SEED_DAY.speaker.name);
  expect(await hasSidewaysScroll(page)).toBe(false);
  expect(await seriousAxe(page)).toEqual([]);
  await page.screenshot({ path: "test-results/role-report.png", fullPage: true });
});

test("signed out, the report goes to the login page", async ({ page }) => {
  await page.goto("/admin/role-report");
  await expect(page).toHaveURL(/\/admin\/login/);
});
