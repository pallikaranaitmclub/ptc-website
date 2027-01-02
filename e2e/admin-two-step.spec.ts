import { expect, test, type Browser, type BrowserContext, type Page } from "@playwright/test";
import { fakeRecoveryToken } from "../src/lib/admin/fake-auth";
import { FAKE_ADMIN, FAKE_HELPER, FAKE_MEMBER, FAKE_STEP_ADMIN, FAKE_STEP_ADMIN_KEY, FAKE_WAITING_ADMIN, FAKE_WAITING_ADMIN_KEY, type FakeUser } from "../src/lib/admin/fake-users";
import { totpCode } from "../src/lib/admin/totp";
import { expectNotice, hasSidewaysScroll, seriousAxe, submit } from "./admin-helpers";
import { T_BEFORE } from "./celebration-seed";
import { readStore, TEST_ENV, waitForTurnstile } from "./forms-helpers";
import { TWO_STEP_PORT, TWO_STEP_URL } from "./two-step-seed";

/**
 * Two-step sign-in for admins, on its own server (port 3107, fake sign-in,
 * store seeded by e2e/two-step-seed.ts, clock fixed at T_BEFORE so the
 * authenticator codes are known). The tests run in order on a small phone
 * (375x667): they set an admin up, confirm another and turn the requirement
 * on, and each step builds on the one before.
 */

const VIEW = { width: 375, height: 667 };
test.use({ baseURL: TWO_STEP_URL, viewport: VIEW });
test.describe.configure({ mode: "serial" });

const codeFor = (key: string) => totpCode(key, new Date(T_BEFORE));
const wrongCodeFor = (key: string) => (codeFor(key) === "000000" ? "111111" : "000000");
const CODE_LABEL = "6 digit code from your authenticator app";
const path = (page: Page) => new URL(page.url()).pathname;

/** Each person keeps one browser for the whole file, like one phone each. */
const phones = new Map<string, BrowserContext>();
async function phoneOf(browser: Browser, user: FakeUser): Promise<Page> {
  let context = phones.get(user.id);
  if (!context) {
    context = await browser.newContext({ baseURL: TWO_STEP_URL, viewport: VIEW });
    phones.set(user.id, context);
  }
  return context.pages()[0] ?? (await context.newPage());
}
test.afterAll(async () => {
  for (const context of phones.values()) await context.close();
});

/** Email and password on the admin sign-in page; resolves once the sign-in page is left. */
async function password(page: Page, user: FakeUser): Promise<void> {
  await page.goto("/admin/login");
  await page.getByLabel("Email").fill(user.email);
  await page.getByLabel("Password").fill(user.password);
  await waitForTurnstile(page);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL((url) => url.pathname !== "/admin/login");
}

async function enterCode(page: Page, code: string, button: string | RegExp = "Continue"): Promise<void> {
  await page.getByLabel(CODE_LABEL).fill(code);
  await submit(page, page.getByRole("button", { name: button }));
}

/**
 * A13 and the design rules for a phone: the main button is on the first
 * screen, at most one primary (filled blue) button is on it, nothing scrolls
 * sideways, no "undefined", "null" or "NaN" is shown, and axe finds nothing serious.
 */
async function expectPhoneScreen(page: Page, mainButton: string | RegExp | null): Promise<void> {
  if (mainButton) {
    const box = await page.getByRole("button", { name: mainButton }).first().boundingBox();
    expect(box, `the "${mainButton}" button is on the page`).not.toBeNull();
    expect(box!.y + box!.height, `the "${mainButton}" button is on the first screen`).toBeLessThanOrEqual(VIEW.height);
    expect(box!.height).toBeGreaterThanOrEqual(48);
  }
  const primaries = await page.evaluate((height) => {
    const filled = [...document.querySelectorAll<HTMLElement>("button, a")].filter((el) => el.className.includes("bg-loyal-blue") && el.className.includes("text-white"));
    return filled.filter((el) => {
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.bottom > 0 && r.top < height;
    }).length;
  }, VIEW.height);
  expect(primaries, "primary buttons on the first screen").toBeLessThanOrEqual(1);
  expect(await hasSidewaysScroll(page)).toBe(false);
  expect(await page.locator("body").innerText()).not.toMatch(/\b(undefined|null|NaN)\b/);
  expect(await seriousAxe(page)).toEqual([]);
}

/** An error notice (role "alert"). */
async function expectError(page: Page, text: string): Promise<void> {
  await expect(page.getByRole("alert").filter({ hasText: text }).first()).toBeVisible();
}

/** The Team row of one admin: the row whose first line is their email, or "You (email)". */
const teamRow = (page: Page, email: string) => page.getByTestId("admin-row").filter({ has: page.locator("p.font-heading", { hasText: email }) });

test("S4: an admin without two-step sign-in gets the admin pages, with a notice that links to the setup page", async ({ browser }) => {
  const page = await phoneOf(browser, FAKE_ADMIN);
  await password(page, FAKE_ADMIN);
  expect(path(page)).toBe("/admin");
  const notice = page.getByTestId("two-step-notice");
  await expect(notice).toHaveText("Set up two-step sign-in. It will soon be required.");
  await notice.getByRole("link", { name: "Set up two-step sign-in" }).click();
  await page.waitForURL((url) => url.pathname === "/admin/two-step");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Two-step sign-in");
  await expectPhoneScreen(page, "Set up two-step sign-in");
});

test("S9: a member who is not an admin is told the setup page is for admins, and nothing is set up", async ({ browser }) => {
  const page = await phoneOf(browser, FAKE_MEMBER);
  await password(page, FAKE_MEMBER);
  await page.goto("/admin/two-step");
  await expectError(page, "This page is for admins.");
  await expect(page.getByRole("button", { name: "Set up two-step sign-in" })).toHaveCount(0);
  await expect(page.getByLabel(CODE_LABEL)).toHaveCount(0);
  await expectPhoneScreen(page, null);
  expect(readStore(TWO_STEP_PORT).mfa_factors.filter((f) => f.user_id === FAKE_MEMBER.id)).toEqual([]);
});

test("S2: after the password an admin with two-step sign-in is asked for the code; a wrong code opens nothing, the right one opens the admin pages", async ({ browser }) => {
  const page = await phoneOf(browser, FAKE_STEP_ADMIN);
  await password(page, FAKE_STEP_ADMIN);
  await page.waitForURL((url) => url.pathname === "/admin/login/code");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Two-step sign-in");
  await expectPhoneScreen(page, "Continue");
  // no admin page shows before the code
  for (const target of ["/admin", "/admin/team", "/admin/settings", "/admin/guests"]) {
    await page.goto(target);
    await page.waitForURL((url) => url.pathname === "/admin/login/code");
  }
  await enterCode(page, wrongCodeFor(FAKE_STEP_ADMIN_KEY));
  await expectError(page, "That code is not right. Check the app and try again.");
  await page.goto("/admin");
  await page.waitForURL((url) => url.pathname === "/admin/login/code");

  await page.getByLabel(CODE_LABEL).fill(codeFor(FAKE_STEP_ADMIN_KEY));
  await page.getByRole("button", { name: "Continue" }).click();
  await page.waitForURL((url) => url.pathname === "/admin");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  // set up already: no notice, and the setup page shows the status only
  await expect(page.getByTestId("two-step-notice")).toHaveCount(0);
  await page.goto("/admin/two-step");
  await expectNotice(page, "Two-step sign-in is on for your login");
  await expect(page.getByRole("button", { name: "Set up two-step sign-in" })).toHaveCount(0);
});

test("S5: with one admin set up, the switch in Settings cannot be turned on yet", async ({ browser }) => {
  const page = await phoneOf(browser, FAKE_STEP_ADMIN);
  await page.goto("/admin/settings");
  const card = page.getByTestId("two-step-switch");
  await expect(card).toContainText("Require two-step sign-in for all admins: Off");
  await expect(card).toContainText("Needs 2 admins with two-step sign-in. Now: 1.");
  await expect(card.getByRole("button", { name: "Turn on" })).toBeDisabled();
});

test("S1: an admin sets up with the key, sees it is on, stays signed in, and the Team page shows the date", async ({ browser }) => {
  const page = await phoneOf(browser, FAKE_ADMIN);
  await page.goto("/admin/two-step");
  await submit(page, page.getByRole("button", { name: "Set up two-step sign-in" }));
  await expect(page.getByTestId("two-step-qr").locator("svg")).toBeVisible();
  const key = (await page.getByTestId("two-step-key").innerText()).replace(/\s+/g, "");
  expect(key).toMatch(/^[A-Z2-7]{16,}$/);
  await expectPhoneScreen(page, "Turn on two-step sign-in");

  await enterCode(page, wrongCodeFor(key), "Turn on two-step sign-in");
  await expectError(page, "That code is not right. Check the app and try again.");
  await page.getByLabel(CODE_LABEL).fill(codeFor(key));
  await page.getByRole("button", { name: "Turn on two-step sign-in" }).click();
  await expectNotice(page, "Two-step sign-in is on for your login");
  await expectPhoneScreen(page, null);

  // still signed in, and no longer asked to set up
  await page.goto("/admin");
  expect(path(page)).toBe("/admin");
  await expect(page.getByTestId("two-step-notice")).toHaveCount(0);
  await page.goto("/admin/team");
  // the fixed clock: 2 Dec 2026, 11:00 AM India time
  await expect(teamRow(page, FAKE_ADMIN.email).getByTestId("admin-two-step")).toHaveText("Two-step sign-in: set up 2 Dec 2026, 11:00 AM");
  await expectPhoneScreen(page, null);
  // the change is in the audit log
  expect(readStore(TWO_STEP_PORT).audit_log.some((a) => a.table_name === "admin_users" && a.action === "update" && a.row_id === FAKE_ADMIN.id && a.actor === FAKE_ADMIN.id)).toBe(true);
});

test("S8: a reset link for a login with two-step sign-in asks for the app code before the new password form", async ({ browser }) => {
  const context = await browser.newContext({ baseURL: TWO_STEP_URL, viewport: VIEW });
  const page = await context.newPage();
  const token = fakeRecoveryToken(`ptc-fake-admin-session:${TEST_ENV.FORMS_GATE_SECRET}`, FAKE_WAITING_ADMIN.id);
  await page.goto(`/admin/auth/confirm?token_hash=${encodeURIComponent(token)}&type=recovery`);
  expect(path(page)).toBe("/admin/reset");
  await expectNotice(page, "Enter the code from your authenticator app first.");
  await expect(page.getByLabel("New password", { exact: true })).toHaveCount(0);
  await expectPhoneScreen(page, "Continue");
  await enterCode(page, wrongCodeFor(FAKE_WAITING_ADMIN_KEY));
  await expectError(page, "That code is not right. Check the app and try again.");
  await expect(page.getByLabel("New password", { exact: true })).toHaveCount(0);

  await page.getByLabel(CODE_LABEL).fill(codeFor(FAKE_WAITING_ADMIN_KEY));
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByLabel("New password", { exact: true })).toBeVisible();
  await expect(page.getByLabel(CODE_LABEL)).toHaveCount(0);
  await context.close();
});

test("S8: the member page 'Set or reset your password' asks for the app code after the email code", async ({ browser }) => {
  const context = await browser.newContext({ baseURL: TWO_STEP_URL, viewport: VIEW });
  const page = await context.newPage();
  await page.goto("/members/password");
  await page.getByLabel("Email").fill(FAKE_WAITING_ADMIN.email);
  await waitForTurnstile(page);
  await submit(page, page.getByRole("button", { name: "Send me a code" }));
  const mail = readStore(TWO_STEP_PORT).outbox.filter((m) => m.to === FAKE_WAITING_ADMIN.email).at(-1);
  const emailCode = /\b(\d{6})\b/.exec(mail!.text)![1];
  await page.getByLabel("6 digit code", { exact: true }).fill(emailCode);
  await page.getByRole("button", { name: "Continue" }).click();
  await expectNotice(page, "Enter the code from your authenticator app first.");
  await expect(page.getByLabel("New password", { exact: true })).toHaveCount(0);
  await expectPhoneScreen(page, "Continue");

  await page.getByLabel(CODE_LABEL).fill(codeFor(FAKE_WAITING_ADMIN_KEY));
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByLabel("New password", { exact: true })).toBeVisible();
  await context.close();
});

test("an admin whose new app waits for another admin sees only the waiting page, until one confirms on the Team page", async ({ browser }) => {
  const waiting = await phoneOf(browser, FAKE_WAITING_ADMIN);
  await password(waiting, FAKE_WAITING_ADMIN);
  await waiting.waitForURL((url) => url.pathname === "/admin/login/code");
  await waiting.getByLabel(CODE_LABEL).fill(codeFor(FAKE_WAITING_ADMIN_KEY));
  await waiting.getByRole("button", { name: "Continue" }).click();
  await waiting.waitForURL((url) => url.pathname === "/admin/two-step");
  await expectNotice(waiting, "Ask another admin to confirm your two-step sign-in");
  await expectPhoneScreen(waiting, null);
  await waiting.goto("/admin/team");
  await waiting.waitForURL((url) => url.pathname === "/admin/two-step");

  const page = await phoneOf(browser, FAKE_STEP_ADMIN);
  await page.goto("/admin/team");
  const row = teamRow(page, FAKE_WAITING_ADMIN.email);
  await expect(row.getByTestId("admin-two-step")).toHaveText("Two-step sign-in: set up 1 Dec 2026, 9:30 AM, waiting for an admin to confirm");
  // nobody confirms their own app
  await expect(teamRow(page, FAKE_STEP_ADMIN.email).getByRole("button", { name: /Confirm two-step/ })).toHaveCount(0);
  await row.getByRole("button", { name: /Confirm two-step/ }).click();
  await expect(row).toContainText(`Confirm two-step for ${FAKE_WAITING_ADMIN.email}? Check with them first, in person or by phone, that they set it up just now.`);
  await expectPhoneScreen(page, null);
  await submit(page, row.getByRole("button", { name: "Yes, confirm" }));
  await expectNotice(page, "Confirmed. They can use the admin pages now.");
  await expect(row.getByTestId("admin-two-step")).toHaveText("Two-step sign-in: set up 1 Dec 2026, 9:30 AM");

  // on the next page load the admin pages open
  await waiting.goto("/admin");
  expect(path(waiting)).toBe("/admin");
  await expect(waiting.getByRole("heading", { level: 1 })).toBeVisible();
});

test("S5: with enough admins set up, an admin turns the switch on after a confirm step, and there is no way to turn it off", async ({ browser }) => {
  const page = await phoneOf(browser, FAKE_STEP_ADMIN);
  await page.goto("/admin/settings");
  const card = page.getByTestId("two-step-switch");
  await card.scrollIntoViewIfNeeded();
  await card.getByRole("button", { name: "Turn on" }).click();
  await expect(card).toContainText("This cannot be turned off from the website");
  // "No, not yet" changes nothing
  await card.getByRole("button", { name: "No, not yet" }).click();
  await expect(card).toContainText("Require two-step sign-in for all admins: Off");
  await card.getByRole("button", { name: "Turn on" }).click();
  await submit(page, card.getByRole("button", { name: "Yes, turn on" }));
  await expect(card).toContainText("Require two-step sign-in for all admins: On");
  await expect(card.getByRole("button")).toHaveCount(0);
  await page.reload();
  await expect(card).toContainText("Require two-step sign-in for all admins: On");
  await expect(card).toContainText("This cannot be turned off from the website.");
  await expect(card.getByRole("button")).toHaveCount(0);
  await expect(card.getByRole("checkbox")).toHaveCount(0);
  const store = readStore(TWO_STEP_PORT);
  expect(store.admin_security.second_step_required).toBe(true);
  expect(store.audit_log.some((a) => a.table_name === "admin_security" && a.actor === FAKE_STEP_ADMIN.id)).toBe(true);
});

test("S6: with the switch on, a new admin sees only the setup page, then waits, and gets the admin pages once another admin confirms", async ({ browser }) => {
  const page = await phoneOf(browser, FAKE_STEP_ADMIN);
  await page.goto("/admin/team");
  await page.getByLabel("Their email").fill(FAKE_HELPER.email);
  await submit(page, page.getByRole("button", { name: "Add as admin" }));
  await expect(teamRow(page, FAKE_HELPER.email).getByTestId("admin-two-step")).toHaveText("Two-step sign-in: not set up");

  const helper = await phoneOf(browser, FAKE_HELPER);
  await password(helper, FAKE_HELPER);
  await helper.waitForURL((url) => url.pathname === "/admin/two-step");
  for (const target of ["/admin", "/admin/team", "/admin/settings"]) {
    await helper.goto(target);
    await helper.waitForURL((url) => url.pathname === "/admin/two-step");
  }
  await expectPhoneScreen(helper, "Set up two-step sign-in");
  await submit(helper, helper.getByRole("button", { name: "Set up two-step sign-in" }));
  const key = (await helper.getByTestId("two-step-key").innerText()).replace(/\s+/g, "");
  await helper.getByLabel(CODE_LABEL).fill(codeFor(key));
  await helper.getByRole("button", { name: "Turn on two-step sign-in" }).click();
  await expectNotice(helper, "Ask another admin to confirm your two-step sign-in");
  await helper.goto("/admin");
  await helper.waitForURL((url) => url.pathname === "/admin/two-step");

  await page.reload();
  const row = teamRow(page, FAKE_HELPER.email);
  await row.getByRole("button", { name: /Confirm two-step/ }).click();
  await submit(page, row.getByRole("button", { name: "Yes, confirm" }));
  await expectNotice(page, "Confirmed. They can use the admin pages now.");

  await helper.goto("/admin");
  expect(path(helper)).toBe("/admin");
  await expect(helper.getByTestId("two-step-notice")).toHaveCount(0);
});
