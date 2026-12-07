import { expect, test } from "@playwright/test";
import { FAKE_ADMIN, FAKE_HELPER, FAKE_MEMBER } from "../src/lib/admin/fake-users";
import { ADMIN_MESSAGES } from "../src/lib/admin/messages";
import { ADMIN_URL, SEED_GUESTS, SEED_MESSAGE, SEED_WISHES } from "./admin-seed";
import { signIn } from "./admin-helpers";
import { readStore, waitForTurnstile } from "./forms-helpers";

test.use({ baseURL: ADMIN_URL });

const ADMIN_ROUTES = [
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
  "/admin/awards",
  "/admin/journey",
  "/admin/faqs",
  "/admin/testimonials",
  "/admin/excom",
  "/admin/excom/new",
  "/admin/gallery",
  "/admin/newsletters",
  "/admin/newsletters/new",
];

// "Seed quote without consent." is an admin-only row (no consent yet).
const SECRETS = [SEED_GUESTS[0].name, SEED_GUESTS[0].phone, SEED_MESSAGE.text, SEED_WISHES.toReject.message, "Seed quote without consent."];

test.describe("A1 signed out", () => {
  for (const path of ADMIN_ROUTES) {
    test(`${path} redirects to the login page`, async ({ page }) => {
      const response = await page.goto(path);
      expect(new URL(page.url()).pathname).toBe("/admin/login");
      expect(response?.status()).toBe(200);
      const html = await page.content();
      for (const s of SECRETS) expect(html).not.toContain(s);
    });
  }
});

test.describe("A2 signed-in non-admin", () => {
  test("sees only the not-an-admin message, on every admin route, with no admin data in the HTML", async ({ page }) => {
    await signIn(page, FAKE_MEMBER);
    for (const path of ADMIN_ROUTES) {
      await page.goto(path);
      await expect(page.getByRole("main").getByRole("alert")).toHaveText(new RegExp(ADMIN_MESSAGES.notAdmin.replace(/\./g, "\\.")));
      await expect(page.getByRole("navigation", { name: "Admin" })).toHaveCount(0);
      const html = await page.content();
      for (const s of SECRETS) expect(html, `${path} leaks "${s}"`).not.toContain(s);
      // the visitor sees the email an admin should add (never a user ID)
      await expect(page.getByText(FAKE_MEMBER.email)).toBeVisible();
      expect(html).not.toContain(FAKE_MEMBER.id);
    }
  });
});

test.describe("A3 sign in, sign out and password reset", () => {
  test("a wrong password shows a plain error", async ({ page }) => {
    await page.goto("/admin/login");
    await page.getByLabel("Email").fill(FAKE_ADMIN.email);
    await page.getByLabel("Password").fill("not-the-password");
    await waitForTurnstile(page);
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page.getByRole("main").getByRole("alert")).toContainText(ADMIN_MESSAGES.wrongPassword);
    expect(new URL(page.url()).pathname).toBe("/admin/login");
  });

  test("an admin signs in, sees the dashboard, and signs out", async ({ page }) => {
    await signIn(page, FAKE_ADMIN);
    await expect(page.getByRole("heading", { level: 1, name: "Dashboard" })).toBeVisible();
    await page.getByRole("button", { name: "Sign out" }).click();
    await page.waitForURL(/\/admin\/login/);
    await expect(page.getByRole("status")).toContainText(ADMIN_MESSAGES.signedOutDone);
    await page.goto("/admin");
    expect(new URL(page.url()).pathname).toBe("/admin/login");
  });

  test("a reset request shows the same neutral message for known and unknown emails", async ({ page }) => {
    for (const email of ["nobody.test@example.com", FAKE_ADMIN.email]) {
      await page.goto("/admin/login");
      await page.getByRole("link", { name: "Forgot your password?" }).click();
      await page.getByLabel("Your email").fill(email);
      await waitForTurnstile(page);
      await page.getByRole("button", { name: "Send me a reset link" }).click();
      await expect(page.getByRole("status")).toHaveText(ADMIN_MESSAGES.resetSent);
    }
  });

  test("the reset link lets a person choose a new password and sign in with it", async ({ page, context }) => {
    await page.goto("/admin/forgot");
    await page.getByLabel("Your email").fill(FAKE_HELPER.email);
    await waitForTurnstile(page);
    await page.getByRole("button", { name: "Send me a reset link" }).click();
    await expect(page.getByRole("status")).toHaveText(ADMIN_MESSAGES.resetSent);
    const mail = readStore(3104).outbox.filter((m) => m.to === FAKE_HELPER.email).at(-1);
    expect(mail?.text).toMatch(/^\/admin\/auth\/confirm\?token_hash=/);
    await page.goto(mail!.text);
    expect(new URL(page.url()).pathname).toBe("/admin/reset");
    const fresh = `new-pass-${Date.now()}`;
    await page.getByLabel("New password", { exact: true }).fill(fresh);
    await page.getByLabel("New password again").fill(fresh);
    await page.getByRole("button", { name: "Save my new password" }).click();
    await expect(page.getByRole("status")).toContainText("Your new password is saved");
    await context.clearCookies();
    await signIn(page, { email: FAKE_HELPER.email, password: fresh });
  });

  test("sign-in sends the Turnstile token; a form posted without one is refused with a plain message", async ({ page }) => {
    await page.goto("/admin/login");
    await expect(page.locator('[data-action="admin_login"]')).toHaveCount(1);
    await page.getByLabel("Email").fill(FAKE_ADMIN.email);
    await page.getByLabel("Password").fill(FAKE_ADMIN.password);
    await waitForTurnstile(page);
    // take the token out, as a script posting the form directly would
    await page.locator('input[name="cf-turnstile-response"]').evaluate((el) => el.remove());
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page.getByRole("main").getByRole("alert")).toContainText(ADMIN_MESSAGES.captcha);
    expect(new URL(page.url()).pathname).toBe("/admin/login");
  });

  test("a signed-in admin cannot use the reset page to change the password", async ({ page }) => {
    await signIn(page, FAKE_ADMIN);
    await page.goto("/admin/reset");
    await expect(page.getByRole("main").getByRole("alert")).toContainText(ADMIN_MESSAGES.linkExpired);
    await expect(page.getByLabel("New password", { exact: true })).toHaveCount(0);
  });

  test("an expired or forged reset link says so", async ({ page }) => {
    await page.goto("/admin/auth/confirm?token_hash=forged.token&type=recovery");
    expect(new URL(page.url()).pathname).toBe("/admin/reset");
    await expect(page.getByRole("main").getByRole("alert")).toContainText("expired");
  });
});

test.describe("A11 admin pages are private", () => {
  test("noindex, no-store, robots disallow, not in the sitemap", async ({ page, request }) => {
    for (const path of ["/admin/login", "/admin"]) {
      const res = await request.get(path, { maxRedirects: 0 });
      expect(res.headers()["cache-control"]).toContain("no-store");
      expect(res.headers()["x-robots-tag"]).toContain("noindex");
    }
    await signIn(page, FAKE_ADMIN);
    for (const path of ["/admin", "/admin/meetings", "/admin/settings"]) {
      const res = await page.goto(path);
      expect(res?.headers()["cache-control"]).toContain("no-store");
      expect(res?.headers()["x-robots-tag"]).toContain("noindex");
      await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);
    }
    const robots = await (await request.get("/robots.txt")).text();
    expect(robots).toMatch(/Disallow: \/admin/);
    const sitemap = await (await request.get("/sitemap.xml")).text();
    expect(sitemap).not.toContain("/admin");
  });
});
