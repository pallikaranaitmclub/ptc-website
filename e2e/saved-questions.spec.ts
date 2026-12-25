import { expect, test } from "@playwright/test";
import { FAKE_PROFILE_MEMBER } from "../src/lib/admin/fake-users";
import { ADMIN_URL } from "./admin-seed";
import { hasSidewaysScroll, memberSignIn, seriousAxe, submit } from "./admin-helpers";

/** Saved Table Topics questions: a member adds and removes their own; a visitor cannot open the page. */
test.use({ baseURL: ADMIN_URL, viewport: { width: 375, height: 812 } });

test("a signed-out visitor is sent to the login page", async ({ page }) => {
  await page.goto("/members/table-topics");
  await expect(page).toHaveURL(/\/members\/login/);
});

test("a member saves a question, sees repeats refused, and removes it", async ({ page }) => {
  await memberSignIn(page, FAKE_PROFILE_MEMBER.email);
  await page.getByRole("link", { name: "Table Topics questions" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Table Topics questions" })).toBeVisible();
  const box = page.getByLabel("Your question");
  const save = page.getByRole("button", { name: "Save question" });
  await submit(page, save);
  await expect(page.getByText("Write one question, up to 300 characters.")).toBeVisible();
  await box.fill("What would you teach a robot?");
  await submit(page, save);
  await expect(page.getByText("Saved. Your question is in the list.")).toBeVisible();
  await expect(box).toHaveValue("");
  const row = page.getByRole("listitem").filter({ hasText: "What would you teach a robot?" });
  await expect(row).toHaveCount(1);
  await box.fill("what would you teach a ROBOT?");
  await submit(page, save);
  await expect(page.getByText("That question is already in the list.")).toBeVisible();
  expect(await hasSidewaysScroll(page)).toBe(false);
  expect(await seriousAxe(page)).toEqual([]);
  await page.screenshot({ path: "test-results/saved-questions.png", fullPage: true });
  await row.getByRole("button", { name: /Remove/ }).click();
  await expect(row).toHaveCount(0);
});
