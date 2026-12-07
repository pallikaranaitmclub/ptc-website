import { expect, test, type Locator } from "@playwright/test";
import { CELEBRATION_MESSAGES } from "../src/lib/forms/celebration-fields";
import { MESSAGES } from "../src/lib/forms/fields";
import { BEFORE_PORT, T_BEFORE } from "./celebration-seed";
import { pinBrowserClock } from "./forms-helpers";

/**
 * Round 1, fix 13: on every public form, a field's error message goes away as
 * soon as the visitor edits that field; the other fields keep theirs until
 * the next submit.
 */

async function expectOnlyThatErrorClears(form: Locator, edit: () => Promise<void>, cleared: string, kept: string) {
  await expect(form.getByText(cleared)).toBeVisible();
  await expect(form.getByText(kept)).toBeVisible();
  await edit();
  await expect(form.getByText(cleared)).toHaveCount(0);
  await expect(form.getByText(kept)).toBeVisible();
}

test.describe("errors clear when the field is edited", () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    // /visit and /100 work out dates in the browser; pin its clock to the servers' clock.
    await pinBrowserClock(page, T_BEFORE);
  });

  test("visit form", async ({ page }) => {
    await page.goto("/visit");
    const form = page.getByRole("form", { name: "Guest registration" });
    await form.getByRole("button", { name: "Register my visit" }).click();
    const name = form.getByLabel("Full name");
    await expect(name).toHaveAttribute("aria-invalid", "true");
    await expectOnlyThatErrorClears(form, () => name.fill("K"), MESSAGES.nameRequired, MESSAGES.guestConsent);
    await expect(name).not.toHaveAttribute("aria-invalid", "true");
    // A checkbox counts as an edit too.
    await form.getByRole("checkbox", { name: /I agree that the club may contact me/ }).check();
    await expect(form.getByText(MESSAGES.guestConsent)).toHaveCount(0);
  });

  test("contact form: editing phone or email clears the either-or rule", async ({ page }) => {
    await page.goto("/contact");
    const form = page.getByRole("form", { name: "Contact message" });
    await form.getByRole("button", { name: "Send message" }).click();
    await expectOnlyThatErrorClears(form, () => form.getByLabel("Email", { exact: true }).fill("a"), MESSAGES.phoneOrEmail, MESSAGES.nameRequired);
    await expect(form.locator("#contact-rule")).toHaveText("Give us a mobile number or an email, or both, so we can reply.");
    await expectOnlyThatErrorClears(form, () => form.getByLabel("Your name").fill("R"), MESSAGES.nameRequired, MESSAGES.messageRequired);
  });

  test("RSVP form", async ({ page }) => {
    await page.goto(`http://localhost:${BEFORE_PORT}/100`);
    const form = page.getByRole("form", { name: "RSVP" });
    await form.getByRole("button", { name: "Send my RSVP" }).click();
    await expectOnlyThatErrorClears(form, () => form.getByRole("radio", { name: "Guest" }).check(), CELEBRATION_MESSAGES.attendeeType, MESSAGES.nameRequired);
  });

  test("guestbook form, and its privacy note", async ({ page }) => {
    await page.goto("/guestbook");
    const form = page.getByRole("form", { name: "Leave a wish" });
    // Round 1, fix 14.
    await expect(form).toContainText("We ask for your name, your wish and, if you like, how you know the club. Never a phone number or email.");
    await form.getByRole("button", { name: "Send my wish" }).click();
    await expectOnlyThatErrorClears(form, () => form.getByLabel("Your wish").fill("Happy day"), CELEBRATION_MESSAGES.wishRequired, MESSAGES.nameRequired);
  });
});
