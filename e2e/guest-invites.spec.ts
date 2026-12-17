import { expect, test, type Page } from "@playwright/test";
import { FAKE_ADMIN, FAKE_BOOKING_MEMBER } from "../src/lib/admin/fake-users";
import { MEMBER_MESSAGES } from "../src/lib/members/messages";
import { ADMIN_URL, SEED_BOOKING, SEED_GUESTS, SEED_INVITE } from "./admin-seed";
import { expectNotice, hasSidewaysScroll, signIn, submit } from "./admin-helpers";
import { SEED_INVITE as DEFAULT_INVITE, T_BEFORE } from "./celebration-seed";
import { pinBrowserClock, readStore, uniqueName, useUniqueIp, waitForTurnstile } from "./forms-helpers";

/**
 * Guest invites and follow-up (spec "Guest invites and follow-up"), all at
 * 375px. The invite form runs on the default server (3100); the admin
 * screens, My profile and the stop page on the admin server (3104), on the
 * fixed clock (Wednesday 2 Dec 2026). Invented names and example.com emails;
 * nothing is sent anywhere but the fake outbox.
 */

const INVITED = SEED_GUESTS[2];

async function phone(page: Page) {
  await page.setViewportSize({ width: 375, height: 812 });
  await pinBrowserClock(page, T_BEFORE);
}

async function register(page: Page, name: string, optIn: boolean, email = "invite.guest@example.com") {
  const form = page.getByRole("form", { name: "Guest registration" });
  await form.getByLabel("Full name").fill(name);
  await form.getByLabel(/Mobile number/).fill("+91 90000 00001");
  await form.getByRole("textbox", { name: /^Email/ }).fill(email);
  await form.getByLabel(/How did you hear about us/).selectOption("Google");
  if (optIn) await form.getByRole("checkbox", { name: /Email me about future meetings/ }).check();
  await form.getByRole("checkbox", { name: /I agree that the club may contact me/ }).check();
  await waitForTurnstile(page);
  await page.getByRole("button", { name: "Register my visit" }).click();
  await expect(page.getByRole("status")).toContainText("Thank you,");
}

test.describe("the invite link on the Visit page", () => {
  test.beforeEach(async ({ page }) => phone(page));

  test("scenario 1: by= records who invited the guest, and the opt-in box (unticked at first) is saved when ticked", async ({ page }) => {
    await useUniqueIp(page);
    const name = uniqueName("Invitee");
    await page.goto(`/visit?m=999&by=${DEFAULT_INVITE.code}`);
    const optIn = page.getByRole("checkbox", { name: /Email me about future meetings/ });
    await expect(optIn).not.toBeChecked();
    // an m that is not a published upcoming meeting changes nothing: the first Sunday stays picked
    await expect(page.getByRole("radio").first()).toBeChecked();
    expect(await hasSidewaysScroll(page)).toBe(false);
    await register(page, name, true);
    const row = readStore().guest_registrations.find((g) => g.full_name === name);
    expect(row).toMatchObject({ invited_by: DEFAULT_INVITE.personId, stage: "registered" });
    expect(row?.email_opt_in_at).toBeTruthy();
  });

  test("scenario 7: a forged code is ignored silently and the guest is still registered", async ({ page }) => {
    await useUniqueIp(page);
    const name = uniqueName("Forged");
    await page.goto("/visit?by=ffffffffffffffff");
    await register(page, name, false);
    const row = readStore().guest_registrations.find((g) => g.full_name === name);
    expect(row).toMatchObject({ invited_by: null, email_opt_in_at: null });
  });
});

test.describe("on the admin server", () => {
  test.use({ baseURL: ADMIN_URL });
  test.describe.configure({ mode: "serial" });
  test.beforeEach(async ({ page }) => phone(page));

  const store = () => readStore(3104);
  const row = (page: Page) => page.getByTestId("guest-row").filter({ hasText: INVITED.name });

  test("m= picks the meeting's Sunday on the guest form and by= rides along", async ({ page, browser }) => {
    // a meeting save refreshes the Visit page's list of meetings on this server
    await signIn(page, FAKE_ADMIN);
    await page.goto(`/admin/meetings/${SEED_BOOKING.meetingId}`);
    await submit(page, page.getByRole("form", { name: "Edit meeting" }).getByRole("button", { name: "Save changes" }));
    await expectNotice(page, /Saved/);

    const visitor = await browser.newPage({ baseURL: ADMIN_URL });
    await phone(visitor);
    await visitor.goto(`/visit?m=${SEED_BOOKING.number}&by=${SEED_INVITE.code}`);
    await expect(visitor.getByRole("radio", { name: "Sunday, 10 January 2027" })).toBeChecked();
    await expect(visitor.locator('input[type="hidden"][name="by"]')).toHaveValue(SEED_INVITE.code);
    await visitor.close();
  });

  test("scenario 4: the guest list shows who invited, the stage, four WhatsApp texts; Came defaults to the visit date and is audited", async ({ page }) => {
    await signIn(page, FAKE_ADMIN);
    await page.goto("/admin/guests");
    const r = row(page);
    await expect(r.getByTestId("guest-invited-by")).toHaveText(SEED_BOOKING.member.name);
    await expect(r.getByTestId("guest-stage")).toHaveText("Registered");
    for (const m of ["welcome", "reminder", "thank_you", "come_again"]) {
      await expect(r.getByTestId(`wa-${m}`)).toHaveAttribute("href", /^https:\/\/wa\.me\/919000000013\?text=Hi%20Invited%2C/);
    }
    await expect(r.getByLabel("On")).toHaveValue(INVITED.visit);
    expect(await hasSidewaysScroll(page)).toBe(false);

    await submit(page, r.getByRole("button", { name: `Came (${INVITED.name})` }));
    await expectNotice(page, `${INVITED.name} is marked as Came (29 November 2026).`);
    const saved = store().guest_registrations.find((g) => g.full_name === INVITED.name);
    expect(saved).toMatchObject({ stage: "came", came_on: INVITED.visit });
    expect(store().audit_log.some((a) => a.table_name === "guest_registrations" && a.row_id === saved?.id)).toBe(true);

    // the filter shows only guests at that stage
    await page.goto("/admin/guests?stage=came");
    await expect(page.getByTestId("guest-row")).toHaveCount(1);
    await expect(row(page).getByTestId("guest-stage")).toHaveText("Came (came 29 November 2026)");
    await page.goto("/admin/guests?stage=joined");
    await expect(page.getByTestId("guest-row")).toHaveCount(0);
    expect(await hasSidewaysScroll(page)).toBe(false);

    await page.goto("/admin");
    await expect(page.getByTestId("guests-month")).toContainText("Guests in December 2026");
    expect(await hasSidewaysScroll(page)).toBe(false);
  });

  test("Settings: Send guest emails is off at first, saved privately and audited, separate from the weekly switch", async ({ page }) => {
    await signIn(page, FAKE_ADMIN);
    await page.goto("/admin/settings");
    const box = page.getByRole("checkbox", { name: "Send guest emails" });
    await expect(box).not.toBeChecked();
    await box.check();
    await submit(page, page.getByRole("button", { name: "Save guest emails" }));
    await expectNotice(page, "The guest emails are on");
    expect(store().site_settings.find((r) => r.key === "guest.emails_on")).toMatchObject({ value: true, is_public: false });
    expect(store().audit_log.some((a) => a.table_name === "site_settings" && a.row_id === "guest.emails_on")).toBe(true);
    await page.getByRole("checkbox", { name: "Send guest emails" }).uncheck();
    await submit(page, page.getByRole("button", { name: "Save guest emails" }));
    await expectNotice(page, "The guest emails are off.");
  });

  test("scenario 1: with Send guest emails on, a guest who gives an email gets the welcome at once, with a stop link; never twice", async ({ page, browser }) => {
    await signIn(page, FAKE_ADMIN);
    await page.goto("/admin/settings");
    await page.getByRole("checkbox", { name: "Send guest emails" }).check();
    await submit(page, page.getByRole("button", { name: "Save guest emails" }));
    await expectNotice(page, "The guest emails are on");

    const email = `${uniqueName("welcome").toLowerCase().replace(/[^a-z0-9]/g, "")}@example.com`;
    const visitor = await browser.newPage({ baseURL: ADMIN_URL });
    await phone(visitor);
    await useUniqueIp(visitor);
    await visitor.goto("/visit");
    await register(visitor, uniqueName("Welcome"), false, email);
    await visitor.close();

    // the welcome is in the outbox when the thank-you shows (or moments after, when slow)
    await expect.poll(() => store().outbox.filter((m) => m.to === email).map((m) => m.subject)).toEqual([expect.stringMatching(/^See you /)]);
    const welcome = store().outbox.find((m) => m.to === email);
    expect(welcome?.from).toBe("Club Weekly Test <weekly@example.com>");
    expect(welcome?.text).toMatch(/\/emails\/guest-stop\/[0-9a-f]{64}/);
    const id = store().guest_registrations.find((g) => g.email === email)?.id;
    expect(store().guest_email_log.filter((l) => l.registration_id === id)).toMatchObject([{ message: "welcome", status: "sent" }]);

    await page.getByRole("checkbox", { name: "Send guest emails" }).uncheck();
    await submit(page, page.getByRole("button", { name: "Save guest emails" }));
    await expectNotice(page, "The guest emails are off.");
  });

  test("the club's general QR code page for posters", async ({ page }) => {
    await signIn(page, FAKE_ADMIN);
    await page.goto("/admin/guests/poster");
    await expect(page.getByTestId("poster-qr").locator("svg")).toBeVisible();
    await expect(page.getByTestId("poster-qr").locator("svg")).toHaveAttribute("aria-label", /\/visit$/);
    expect(await hasSidewaysScroll(page)).toBe(false);
  });

  test("My profile: the member's own invite link, its QR code and the WhatsApp text", async ({ page }) => {
    await page.goto("/members/login");
    await page.getByLabel("Email").fill(FAKE_BOOKING_MEMBER.email);
    await waitForTurnstile(page);
    await submit(page, page.getByRole("button", { name: "Send me a code" }));
    await expectNotice(page, MEMBER_MESSAGES.codeSent);
    const code = /\b(\d{6})\b/.exec(store().outbox.filter((m) => m.to === FAKE_BOOKING_MEMBER.email).at(-1)?.text ?? "")?.[1] ?? "";
    await page.getByLabel("6 digit code").fill(code);
    await page.getByRole("button", { name: "Sign in" }).click();
    await page.waitForURL((url) => url.pathname === "/members");

    const invite = page.getByTestId("invite-guest");
    await expect(invite.getByTestId("invite-link")).toContainText(`/visit?`);
    await expect(invite.getByTestId("invite-link")).toContainText(`by=${SEED_INVITE.code}`);
    await expect(invite.getByTestId("invite-qr").locator("svg")).toBeVisible();
    await expect(invite.getByTestId("invite-text")).toContainText(`by=${SEED_INVITE.code}`);
    await expect(invite.getByRole("button", { name: "Copy for WhatsApp" })).toBeVisible();
    expect(await hasSidewaysScroll(page)).toBe(false);
  });

  test("scenario 6: the guest's stop link turns off every guest email for that email address", async ({ page }) => {
    await page.goto(`/emails/guest-stop/${SEED_INVITE.guestStopToken}`);
    expect(await hasSidewaysScroll(page)).toBe(false);
    await page.getByRole("button", { name: "Stop these emails" }).click();
    await expect(page.getByText("Done. The club will not email you again about your visits.")).toBeVisible();
    expect(store().guest_registrations.find((g) => g.full_name === INVITED.name)?.emails_stopped_at).toBeTruthy();
  });
});
