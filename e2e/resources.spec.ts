import { expect, test } from "@playwright/test";
import { FAKE_ADMIN, FAKE_PROFILE_MEMBER } from "../src/lib/admin/fake-users";
import { ADMIN_URL } from "./admin-seed";
import { hasSidewaysScroll, memberSignIn, seriousAxe, signIn, submit } from "./admin-helpers";

/** Club resources: an admin adds links, a signed-in member sees the shown ones, a visitor sees none. */
test.use({ baseURL: ADMIN_URL, viewport: { width: 375, height: 812 } });
test.describe.configure({ mode: "serial" });

test("a signed-out visitor is sent to the login page", async ({ page }) => {
  await page.goto("/members/resources");
  await expect(page).toHaveURL(/\/members\/login/);
});

test("an admin adds, orders and drafts resources", async ({ page }) => {
  await signIn(page, FAKE_ADMIN);
  const add = async (title: string, url: string, group: string, shown = true) => {
    await page.goto("/admin/resources/new");
    await page.getByLabel("Title").fill(title);
    await page.getByLabel("Link", { exact: true }).fill(url);
    await page.getByLabel("Group").selectOption({ label: group });
    if (!shown) await page.getByLabel("Show to members").uncheck();
    await submit(page, page.getByRole("button", { name: "Add this resource" }));
  };
  await add("Bad link", "http://example.com/a", "Other");
  await expect(page.getByText("Paste the full link, starting with https://")).toBeVisible();
  await add("First video", "https://youtu.be/sample1", "Meeting roles");
  await expect(page.getByText("Saved.")).toBeVisible();
  await add("Second guide", "https://example.com/guide.pdf", "Meeting roles");
  await expect(page.getByText("Saved.")).toBeVisible();
  await add("Hidden draft", "https://example.com/draft", "Other", false);
  await expect(page.getByText("Saved.")).toBeVisible();

  await page.goto("/admin/resources");
  const second = page.getByTestId("resource-row").filter({ hasText: "Second guide" });
  await submit(page, second.getByRole("button", { name: /Move up/ }));
  await expect(page.getByTestId("resource-row").first()).toContainText("Second guide");
  // The title streams in again after the refresh.
  await expect(page).toHaveTitle(/Resources/);
  expect(await hasSidewaysScroll(page)).toBe(false);
  expect(await seriousAxe(page)).toEqual([]);
  await page.screenshot({ path: "test-results/resources-admin.png", fullPage: true });
});

test("a member opens them from My profile and never sees a draft", async ({ page }) => {
  await memberSignIn(page, FAKE_PROFILE_MEMBER.email);
  await page.getByRole("link", { name: "Club resources" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Club resources" })).toBeVisible();
  const group = page.getByTestId("resource-group").filter({ hasText: "Meeting roles" });
  await expect(group.getByRole("listitem").first()).toContainText("Second guide");
  await expect(group.getByRole("link", { name: /First video/ })).toHaveAttribute("href", "https://youtu.be/sample1");
  await expect(page.getByText("Hidden draft")).toHaveCount(0);
  expect(await hasSidewaysScroll(page)).toBe(false);
  expect(await seriousAxe(page)).toEqual([]);
  await page.screenshot({ path: "test-results/resources-member.png", fullPage: true });
});
