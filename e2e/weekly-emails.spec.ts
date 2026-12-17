import { expect, test } from "@playwright/test";
import { FAKE_ADMIN } from "../src/lib/admin/fake-users";
import { ADMIN_URL } from "./admin-seed";
import { expectNotice, hasSidewaysScroll, signIn, submit } from "./admin-helpers";
import { readStore } from "./forms-helpers";

/**
 * Weekly emails on the admin screens (spec "Weekly announcement cycle",
 * scenario 6) on the admin test server (port 3104, fake store, clock fixed
 * on Wednesday 2 Dec 2026). The next website meeting is Meeting #98. Emails
 * go only to the fake outbox. The stop link and the member's own switch are
 * in member-login.spec.ts (same store, in order with that member's sign-ins).
 */
test.use({ baseURL: ADMIN_URL });
test.describe.configure({ mode: "serial" });

const store = () => readStore(3104);
const MESSAGES = ["roles_open", "still_open", "details", "final_agenda"];

test("scenario 6: with the switch off the dashboard shows all four texts and previews; Send test to me reaches only the admin", async ({ page }) => {
  await signIn(page, FAKE_ADMIN);
  const panel = page.getByTestId("this-week");
  await expect(panel).toContainText("Weekly emails are off.");
  await expect(panel).toContainText(/Meeting #\d+/);
  for (const m of MESSAGES) await expect(page.getByTestId(`weekly-${m}`)).toBeVisible();
  await expect(page.getByTestId("weekly-roles_open")).toContainText("Roles open");

  // the WhatsApp text and the email preview are there to read
  await page.getByTestId("weekly-wa-roles_open").getByText("Show the text").click();
  await expect(page.getByLabel("Copy WhatsApp text: Roles open: the text")).toHaveValue(/Meeting #\d+/);
  await page.getByTestId("weekly-final_agenda").getByText("Email preview").click();
  await expect(page.getByTestId("weekly-final_agenda")).toContainText("Agenda for Meeting #");

  const before = store().outbox.length;
  await submit(page, page.getByRole("button", { name: "Send test to me (Roles open)" }));
  await expectNotice(page, `Test sent to ${FAKE_ADMIN.email}.`);
  const sent = store().outbox.slice(before);
  expect(sent).toHaveLength(1);
  expect(sent[0]).toMatchObject({ to: FAKE_ADMIN.email });
  expect(sent[0].subject).toMatch(/^\[Test\] Roles open for Meeting #\d+$/);
  // nothing in the send log or the run log: a test is not a run
  expect(store().weekly_email_log ?? []).toEqual([]);
});

test("Settings: the admin turns Send weekly emails on (private, audited) and the dashboard says so", async ({ page }) => {
  await signIn(page, FAKE_ADMIN);
  await page.goto("/admin/settings");
  const box = page.getByRole("checkbox", { name: "Send weekly emails" });
  await expect(box).not.toBeChecked();
  await box.check();
  await submit(page, page.getByRole("button", { name: "Save weekly emails" }));
  await expectNotice(page, "The weekly emails are on");
  expect(store().site_settings.find((r) => r.key === "weekly.emails_on")).toMatchObject({ value: true, is_public: false });
  expect(store().audit_log.filter((a) => a.table_name === "site_settings" && a.row_id === "weekly.emails_on")).not.toHaveLength(0);
  await page.goto("/admin");
  await expect(page.getByTestId("this-week")).toContainText("Weekly emails are on.");

  // and off again, so other tests see the default
  await page.goto("/admin/settings");
  await page.getByRole("checkbox", { name: "Send weekly emails" }).uncheck();
  await submit(page, page.getByRole("button", { name: "Save weekly emails" }));
  await expectNotice(page, "The weekly emails are off.");
});

test("mobile at 375px: the This week panel fits the screen", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 800 });
  await signIn(page, FAKE_ADMIN);
  await expect(page.getByTestId("this-week")).toBeVisible();
  expect(await hasSidewaysScroll(page)).toBe(false);
});
