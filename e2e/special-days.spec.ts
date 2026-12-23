import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { FAKE_ADMIN, FAKE_PROFILE_MEMBER } from "../src/lib/admin/fake-users";
import { MEMBER_MESSAGES } from "../src/lib/members/messages";
import { ADMIN_URL, SEED_MEMBER } from "./admin-seed";
import { expectNotice, hasSidewaysScroll, signIn, submit } from "./admin-helpers";
import { readStore, waitForTurnstile } from "./forms-helpers";

/** Birthdays and anniversaries: a member adds theirs, an admin sees them and sets where the alert goes. */
test.use({ baseURL: ADMIN_URL, viewport: { width: 375, height: 812 } });
test.describe.configure({ mode: "serial" });
const row = () => readStore(3104).member_special_days.find((r) => r.person_id === SEED_MEMBER.personId);

test("a member adds a birthday on My profile; half a date is refused", async ({ page }) => {
  await page.goto("/members/login");
  await page.getByLabel("Email").fill(FAKE_PROFILE_MEMBER.email);
  await waitForTurnstile(page);
  await submit(page, page.getByRole("button", { name: "Send me a code" }));
  await expectNotice(page, MEMBER_MESSAGES.codeSent);
  const code = /\b(\d{6})\b/.exec(readStore(3104).outbox.filter((m) => m.to === FAKE_PROFILE_MEMBER.email).at(-1)!.text)![1];
  await page.getByLabel("6 digit code").fill(code);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL((url) => url.pathname === "/members");

  const birthday = page.getByRole("group", { name: /Birthday/ });
  await birthday.getByLabel("Day").selectOption("5");
  await submit(page, page.getByRole("button", { name: "Save dates" }));
  await expect(page.getByTestId("special-days")).toContainText("Choose both the day and the month");
  expect(row()).toBeUndefined();
  await birthday.getByLabel("Month").selectOption({ label: "December" });
  await submit(page, page.getByRole("button", { name: "Save dates" }));
  await expectNotice(page, MEMBER_MESSAGES.datesSaved);
  expect(row()).toMatchObject({ birthday_month: 12, birthday_day: 5, anniversary_month: null });
  expect(await hasSidewaysScroll(page)).toBe(false);
  await page.getByTestId("special-days").screenshot({ path: "test-results/special-days-member.png" });
});

test("an admin sees it coming up, turns the alert on and sends a test", async ({ page }) => {
  await signIn(page, FAKE_ADMIN);
  await page.goto("/admin/birthdays");
  await expect(page.getByTestId("coming-up")).toContainText("5 December");
  await expect(page.getByTestId("missing-dates")).toContainText("Let us celebrate you!");
  await page.getByLabel("Send the alert to").fill("vpe.alerts@example.com");
  await submit(page, page.getByRole("button", { name: "Save alert email" }));
  await expect(page.getByTestId("special-days-alert")).toContainText("On, to vpe.alerts@example.com.");
  await submit(page, page.getByRole("button", { name: "Send a test alert" }));
  await expect.poll(() => readStore(3104).outbox.filter((m) => m.to === "vpe.alerts@example.com").map((m) => m.subject)).toEqual(["[Test] Birthday today: Sample Member"]);
  expect(await hasSidewaysScroll(page)).toBe(false);
  const bad = (await new AxeBuilder({ page }).analyze()).violations.filter((v) => v.impact === "serious" || v.impact === "critical");
  expect(bad.map((v) => v.id)).toEqual([]);
  await page.screenshot({ path: "test-results/special-days-admin.png", fullPage: true });
});
