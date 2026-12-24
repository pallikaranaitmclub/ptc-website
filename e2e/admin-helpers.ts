import AxeBuilder from "@axe-core/playwright";
import { expect, type Page } from "@playwright/test";
import { FAKE_USERS, type FakeUser } from "../src/lib/admin/fake-users";
import { waitForTurnstile } from "./forms-helpers";

/** Sign in on the admin test server with one of the fixed fake logins (after the Turnstile test widget has its token). */
export async function signIn(page: Page, user: Pick<FakeUser, "email" | "password">): Promise<void> {
  await page.goto("/admin/login");
  await page.getByLabel("Email").fill(user.email);
  await page.getByLabel("Password").fill(user.password);
  await waitForTurnstile(page);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL((url) => url.pathname === "/admin");
}

/** Sign in at /members/login with one of the fixed fake logins. */
export async function memberSignIn(page: Page, email: string, password = FAKE_USERS.find((u) => u.email === email)!.password): Promise<void> {
  await page.goto("/members/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await waitForTurnstile(page);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL((url) => url.pathname === "/members");
}

export async function seriousAxe(page: Page): Promise<string[]> {
  const results = await new AxeBuilder({ page }).analyze();
  return results.violations
    .filter((v) => v.impact === "serious" || v.impact === "critical")
    .map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`);
}

export async function hasSidewaysScroll(page: Page): Promise<boolean> {
  return page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
}

/** The number on a dashboard tile. */
export async function tileCount(page: Page, testId: string): Promise<number> {
  const text = await page.getByTestId(testId).innerText();
  return Number(/\d+/.exec(text)?.[0]);
}

export async function expectNotice(page: Page, text: string | RegExp, options?: { timeout?: number }): Promise<void> {
  await expect(page.getByRole("status").filter({ hasText: text }).first()).toBeVisible(options);
}

/** Tap or click a submit button and wait until the Server Action has answered (saves and refreshes are done). */
export async function submit(page: Page, button: ReturnType<Page["getByRole"]>, how: "click" | "tap" = "click"): Promise<void> {
  const answered = page.waitForResponse((r) => r.request().method() === "POST" && r.request().headers()["next-action"] !== undefined);
  await (how === "tap" ? button.tap() : button.click());
  await answered;
}
