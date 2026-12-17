import { expect, test, type Page } from "@playwright/test";
import { FAKE_SESSION_COOKIE } from "../src/lib/admin/fake-auth";
import { FAKE_MEMBER, FAKE_PROFILE_MEMBER } from "../src/lib/admin/fake-users";
import { MEMBER_MESSAGES } from "../src/lib/members/messages";
import { ADMIN_URL, SEED_MEMBER, SEED_STOP_TOKEN } from "./admin-seed";
import { expectNotice, hasSidewaysScroll, submit } from "./admin-helpers";
import { readStore, waitForTurnstile } from "./forms-helpers";

/**
 * Member login and My profile (spec "Member login", slice 1, A1 to A5) on the
 * admin test server: the fake sign-in "emails" the 6 digit code into the fake
 * outbox, and the seed has an invented member whose login is linked to their
 * people row (SEED_MEMBER). The tests run in order on one store.
 */
test.use({ baseURL: ADMIN_URL });
test.describe.configure({ mode: "serial" });

const store = () => readStore(3104);
const mailsTo = (email: string) => store().outbox.filter((m) => m.to === email);
const latestCode = (email: string) => /\b(\d{6})\b/.exec(mailsTo(email).at(-1)?.text ?? "")?.[1] ?? "";

async function publicText(page: Page, path: string): Promise<string> {
  return (await (await page.request.get(path)).text()).replace(/\s+/g, " ");
}

async function requestCode(page: Page, email: string): Promise<void> {
  await page.goto("/members/login");
  await page.getByLabel("Email").fill(email);
  await waitForTurnstile(page);
  await submit(page, page.getByRole("button", { name: "Send me a code" }));
}

async function signInWithCode(page: Page, email: string): Promise<void> {
  await requestCode(page, email);
  await expectNotice(page, MEMBER_MESSAGES.codeSent);
  await page.getByLabel("6 digit code").fill(latestCode(email));
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL((url) => url.pathname === "/members");
}

test("A4 /members signed out goes to the member login page, which is never cached or indexed", async ({ page, request }) => {
  await page.goto("/members");
  expect(new URL(page.url()).pathname).toBe("/members/login");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Member login");
  for (const path of ["/members", "/members/login"]) {
    const res = await request.get(path, { maxRedirects: 0 });
    expect(res.headers()["cache-control"], path).toContain("no-store");
    expect(res.headers()["x-robots-tag"], path).toContain("noindex");
  }
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);
  expect(await (await request.get("/robots.txt")).text()).toMatch(/Disallow: \/members/);
  expect(await (await request.get("/sitemap.xml")).text()).not.toContain("/members");
});

test("A1 the email step shows the Turnstile widget with the member_login action", async ({ page }) => {
  await page.goto("/members/login");
  await expect(page.locator('[data-action="member_login"]')).toHaveCount(1);
});

test("A2 an email with no login gets the plain message and no email is sent", async ({ page }) => {
  const email = "nobody.member@example.com";
  await requestCode(page, email);
  await expect(page.getByRole("main").getByRole("alert")).toContainText("This email isn't set up for member login. Ask ExCom.");
  expect(mailsTo(email)).toHaveLength(0);
  await expect(page.getByLabel("6 digit code")).toHaveCount(0);
});

test("A3 a wrong code says so and the member can ask for a new code", async ({ page }) => {
  await requestCode(page, FAKE_PROFILE_MEMBER.email);
  await expectNotice(page, MEMBER_MESSAGES.codeSent);
  const right = latestCode(FAKE_PROFILE_MEMBER.email);
  await page.getByLabel("6 digit code").fill(right === "000000" ? "111111" : "000000");
  await submit(page, page.getByRole("button", { name: "Sign in" }));
  await expect(page.getByRole("main").getByRole("alert")).toContainText(MEMBER_MESSAGES.wrongCode);
  expect(new URL(page.url()).pathname).toBe("/members/login");
  await page.getByRole("button", { name: "Get a new code" }).click();
  await expect(page.getByLabel("Email")).toHaveValue(FAKE_PROFILE_MEMBER.email);
  await expect(page.getByRole("button", { name: "Send me a code" })).toBeVisible();
});

test("A3 and A5 code, My profile, turn on Show my profile, save: the public site shows it at once; off hides it again", async ({ page, context }) => {
  expect(await publicText(page, "/wall-of-fame")).not.toContain(SEED_MEMBER.name);
  await signInWithCode(page, FAKE_PROFILE_MEMBER.email);

  const session = (await context.cookies()).find((c) => c.name === FAKE_SESSION_COOKIE);
  expect(session?.httpOnly).toBe(true);

  await expect(page.getByRole("heading", { level: 1 })).toHaveText("My profile");
  const name = page.getByLabel("Full name");
  await expect(name).toHaveValue(SEED_MEMBER.name);
  await expect(name).toHaveAttribute("readonly", "");
  await expect(page.getByLabel("Phone on file")).toHaveValue(SEED_MEMBER.phone);
  await expect(page.getByLabel("Email on file")).toHaveValue(SEED_MEMBER.email);
  await expect(page.getByText("Ask ExCom to change these.")).toBeVisible();
  for (const label of ["Show my profile", "Show my photo", "Show my phone", "Show my email"]) {
    await expect(page.getByRole("checkbox", { name: label })).not.toBeChecked();
  }

  await page.getByLabel("About me").fill("I joined the club to speak with confidence.");
  await page.getByRole("checkbox", { name: "Show my profile" }).check();
  await submit(page, page.getByRole("button", { name: "Save my profile" }));
  await expectNotice(page, MEMBER_MESSAGES.saved);

  const row = store().people.find((p) => p.id === SEED_MEMBER.personId)!;
  expect(row).toMatchObject({
    full_name: SEED_MEMBER.name,
    phone: SEED_MEMBER.phone,
    email: SEED_MEMBER.email,
    bio: "I joined the club to speak with confidence.",
    consent_profile: true,
    consent_photo: false,
    consent_phone: false,
    consent_email: false,
  });
  const audit = store().audit_log.filter((a) => a.row_id === SEED_MEMBER.personId).at(-1);
  expect(audit).toMatchObject({ actor: FAKE_PROFILE_MEMBER.id, table_name: "people", action: "update", changed_columns: ["bio", "consent_profile"] });

  await expect.poll(() => publicText(page, "/wall-of-fame")).toContain(SEED_MEMBER.name);
  expect(await publicText(page, "/wall-of-fame")).toContain(SEED_MEMBER.award);

  // after a reload the page shows what was saved
  await page.reload();
  await expect(page.getByRole("checkbox", { name: "Show my profile" })).toBeChecked();

  // scenario 7: turning it off hides the member again
  await page.getByRole("checkbox", { name: "Show my profile" }).uncheck();
  await submit(page, page.getByRole("button", { name: "Save my profile" }));
  await expectNotice(page, MEMBER_MESSAGES.saved);
  await expect.poll(() => publicText(page, "/wall-of-fame")).not.toContain(SEED_MEMBER.name);
});

test("mobile at 375px: login and My profile fit the screen; sign out ends the session", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 800 });
  await page.goto("/members/login");
  expect(await hasSidewaysScroll(page)).toBe(false);
  await signInWithCode(page, FAKE_PROFILE_MEMBER.email);
  expect(await hasSidewaysScroll(page)).toBe(false);
  await page.getByRole("button", { name: "Sign out" }).click();
  await page.waitForURL((url) => url.pathname === "/members/login");
  await expectNotice(page, MEMBER_MESSAGES.signedOutDone);
  await page.goto("/members");
  expect(new URL(page.url()).pathname).toBe("/members/login");
});

test("scenario 5: a login with no linked person sees the plain message and no form", async ({ page }) => {
  await signInWithCode(page, FAKE_MEMBER.email);
  await expect(page.getByRole("main")).toContainText("Your login isn't linked to a member profile yet. Ask ExCom.");
  await expect(page.getByRole("button", { name: "Save my profile" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Sign out" })).toBeVisible();
});

test("weekly emails: the stop link changes nothing until its button is pressed; then My profile shows the reminder emails off", async ({ page }) => {
  const person = () => store().people.find((p) => p.id === SEED_MEMBER.personId)!;
  expect(person().weekly_emails ?? true).toBe(true);

  // opening the link (as a mail scanner would) changes nothing
  await page.goto(`/emails/stop/${SEED_STOP_TOKEN}`);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Stop meeting reminder emails");
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);
  expect(person().weekly_emails ?? true).toBe(true);

  await page.getByRole("button", { name: "Stop these emails" }).click();
  await expectNotice(page, "You will not get the meeting reminder emails any more.");
  expect(person().weekly_emails).toBe(false);
  expect(store().audit_log.filter((a) => a.row_id === SEED_MEMBER.personId).at(-1)).toMatchObject({ actor: null, table_name: "people", changed_columns: ["weekly_emails"] });

  // a made-up link says it is not valid, with no button
  await page.goto(`/emails/stop/${"0".repeat(64)}`);
  await page.getByRole("button", { name: "Stop these emails" }).click();
  await expect(page.getByRole("main")).toContainText("This link is not valid.");
  await page.goto("/emails/stop/not-a-token");
  await expect(page.getByRole("main")).toContainText("This link is not valid.");
  await expect(page.getByRole("button", { name: "Stop these emails" })).toHaveCount(0);

  // My profile shows the switch off; the member turns it back on
  await signInWithCode(page, FAKE_PROFILE_MEMBER.email);
  const reminders = page.getByRole("checkbox", { name: "Meeting reminder emails" });
  await expect(reminders).not.toBeChecked();
  await reminders.check();
  await submit(page, page.getByRole("button", { name: "Save email choice" }));
  await expectNotice(page, MEMBER_MESSAGES.remindersOn);
  expect(person().weekly_emails).toBe(true);
});
