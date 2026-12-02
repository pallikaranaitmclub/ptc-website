import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { MESSAGES } from "../src/lib/forms/fields";
import { ipHash, readStore, TEST_ENV, TEST_IP_HEADER, uniqueIp, uniqueName, useUniqueIp, waitForTurnstile } from "./forms-helpers";

const axeBad = async (page: import("@playwright/test").Page) => {
  const results = await new AxeBuilder({ page }).analyze();
  return results.violations
    .filter((v) => v.impact === "serious" || v.impact === "critical")
    .map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`);
};

test.describe("contact page", () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
  });

  test("shows venue, meeting time, map card, WhatsApp and phone", async ({ page }) => {
    await page.goto("/contact");
    await expect(page.locator("h1")).toHaveCount(1);
    const main = page.getByRole("main");
    const text = (await main.innerText()).replace(/\s+/g, " ");
    for (const s of ["Little Millennium Preschool, Pallikaranai", "9-29, 5th Cross Street, Kamakoti Nagar", "4:00 PM to 6:00 PM", "TM Guru R", "+91 91599 81834"]) {
      expect(text).toContain(s);
    }
    await expect(main.locator('a[href="tel:+919159981834"]').first()).toBeAttached();
    const wa = main.getByRole("link", { name: /WhatsApp/ }).first();
    expect(new URL((await wa.getAttribute("href")) ?? "").pathname).toBe("/919159981834");
    await expect(main.getByRole("button", { name: "Show map" })).toBeVisible();
    // The either-or rule is shown before anyone submits.
    await expect(page.getByRole("form", { name: "Contact message" })).toContainText(
      "Give us a mobile number or an email, or both, so we can reply.",
    );
  });

  test("F6 neither phone nor email: the rule is named, nothing saved", async ({ page }) => {
    const ip = await useUniqueIp(page);
    await page.goto("/contact");
    const form = page.getByRole("form", { name: "Contact message" });
    await form.getByLabel("Your name").fill(uniqueName("Ravi"));
    await form.getByLabel(/^Message/).fill("When do you meet?");
    await form.getByRole("checkbox").check();
    await page.getByRole("button", { name: "Send message" }).click();
    await expect(form.getByText(MESSAGES.phoneOrEmail)).toBeVisible();
    await expect(form.getByLabel(/Mobile number/)).toHaveAttribute("aria-invalid", "true");
    expect(await axeBad(page)).toEqual([]);
    expect(readStore().form_rate_limits.filter((r) => r.ip_hash === ipHash(ip))).toHaveLength(0);
  });

  test("F6 valid message is saved, the alert is sent, success text shown", async ({ page }) => {
    const ip = await useUniqueIp(page);
    const name = uniqueName("Meena");
    await page.goto("/contact");
    const form = page.getByRole("form", { name: "Contact message" });
    await form.getByLabel("Your name").fill(name);
    await form.getByLabel(/Email/).fill("meena@example.com");
    await form.getByLabel(/^Message/).fill("Can I bring a friend on Sunday?");
    await form.getByRole("checkbox").check();
    await waitForTurnstile(page);
    await page.getByRole("button", { name: "Send message" }).click();
    await expect(page.getByRole("status")).toContainText("Thank you. TM Guru R will get back to you soon.");
    // Round 1, fix 9: no form heading left above the thank-you.
    await expect(page.getByRole("heading", { name: "Send us a message" })).toHaveCount(0);
    const store = readStore();
    const rows = store.contact_messages.filter((r) => r.full_name === name);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ email: "meena@example.com", phone: null, alert_status: "sent" });
    expect(store.form_rate_limits.filter((r) => r.ip_hash === ipHash(ip))).toHaveLength(1);
    const mails = store.outbox.filter((m) => m.text.includes(name));
    expect(mails).toHaveLength(1);
    expect(mails[0].to).toBe(TEST_ENV.VPM_ALERT_EMAIL);
    expect(mails[0].text).toContain("Can I bring a friend on Sunday?");
  });

  test("F6 the 1000 character limit is enforced and counted", async ({ page }) => {
    const ip = await useUniqueIp(page);
    await page.goto("/contact");
    const form = page.getByRole("form", { name: "Contact message" });
    const message = form.getByLabel(/^Message/);
    await expect(form.getByText("0 of 1000 characters")).toBeVisible();
    await message.fill("a".repeat(1000));
    await expect(form.getByText("1000 of 1000 characters")).toBeVisible();
    await message.fill("a".repeat(1001));
    await expect(form.getByText(/1001 of 1000 characters/)).toBeVisible();
    await form.getByLabel("Your name").fill(uniqueName("Long"));
    await form.getByLabel(/Email/).fill("long@example.com");
    await form.getByRole("checkbox").check();
    await page.getByRole("button", { name: "Send message" }).click();
    await expect(message).toHaveAttribute("aria-invalid", "true");
    await expect(form.getByText(MESSAGES.messageTooLong)).toBeVisible();
    expect(readStore().form_rate_limits.filter((r) => r.ip_hash === ipHash(ip))).toHaveLength(0);
  });

  test("F9 /contact has no serious axe violations and submits by keyboard", async ({ page }) => {
    await useUniqueIp(page);
    await page.goto("/contact");
    expect(await axeBad(page)).toEqual([]);
    const name = uniqueName("Arun");
    await page.getByLabel("Your name").focus();
    await page.keyboard.type(name);
    await page.keyboard.press("Tab");
    await page.keyboard.type("+91 90000 00003");
    await page.keyboard.press("Tab");
    await page.keyboard.press("Tab");
    await page.keyboard.type("Is there parking nearby?");
    for (let i = 0; i < 6; i++) {
      await page.keyboard.press("Tab");
      const focused = await page.evaluate(() => ({
        name: document.activeElement?.getAttribute("name"),
        type: document.activeElement?.getAttribute("type"),
      }));
      if (focused.name === "consent") await page.keyboard.press("Space");
      if (focused.type === "submit") break;
    }
    await waitForTurnstile(page);
    await expect(page.getByRole("button", { name: "Send message" })).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("status")).toContainText("Thank you.");
    expect(readStore().contact_messages.filter((r) => r.full_name === name)).toHaveLength(1);
  });

  test("round 1 fix 7: phone and email carry no (optional) mark, the either-or rule sits above them", async ({ page }) => {
    await page.goto("/contact");
    const form = page.getByRole("form", { name: "Contact message" });
    await expect(page.getByRole("heading", { name: "Send us a message" })).toBeVisible();
    await expect(form).not.toContainText("(optional)");
    await expect(form.getByLabel("Mobile number", { exact: true })).toBeVisible();
    await expect(form.getByLabel("Email", { exact: true })).toBeVisible();
    // Neither field is required on its own; both point at the rule.
    for (const label of ["Mobile number", "Email"]) {
      const input = form.getByLabel(label, { exact: true });
      await expect(input).not.toHaveAttribute("aria-required", "true");
      await expect(input).toHaveAttribute("aria-describedby", /contact-rule/);
    }
    const rule = form.locator("#contact-rule");
    await expect(rule).toHaveText("Give us a mobile number or an email, or both, so we can reply.");
    const [ruleY, phoneY] = await Promise.all([rule.boundingBox(), form.getByLabel("Mobile number", { exact: true }).boundingBox()]);
    expect(ruleY!.y).toBeLessThan(phoneY!.y);
    await expect(page.locator('[data-action="contact"]')).toHaveCount(1); // round 1, fix 4
  });

  test("round 1 fix 2: a spoofed x-forwarded-for is ignored, the rate limit uses the trusted IP", async ({ page }) => {
    const ip = uniqueIp();
    const spoofed = uniqueIp();
    await page.setExtraHTTPHeaders({ [TEST_IP_HEADER]: ip, "x-forwarded-for": spoofed });
    const name = uniqueName("Spoof");
    await page.goto("/contact");
    const form = page.getByRole("form", { name: "Contact message" });
    await form.getByLabel("Your name").fill(name);
    await form.getByLabel("Email", { exact: true }).fill("spoof@example.com");
    await form.getByLabel(/^Message/).fill("Hello");
    await form.getByRole("checkbox").check();
    await waitForTurnstile(page);
    await page.getByRole("button", { name: "Send message" }).click();
    await expect(page.getByRole("status")).toContainText("Thank you.");
    const limits = readStore().form_rate_limits;
    expect(limits.filter((r) => r.ip_hash === ipHash(ip))).toHaveLength(1);
    expect(limits.filter((r) => r.ip_hash === ipHash(spoofed))).toHaveLength(0);
  });
});
