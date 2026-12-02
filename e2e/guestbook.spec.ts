import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { FOOTER_STATEMENT_1, FOOTER_STATEMENT_2 } from "../src/content/brand";
import { MESSAGES } from "../src/lib/forms/fields";
import { CELEBRATION_MESSAGES } from "../src/lib/forms/celebration-fields";
import {
  APPROVED,
  BEFORE_PORT,
  BUSY_IP,
  HTML_WISH,
  MULTILINE_WISH,
  PENDING_WISH,
  REJECTED_WISH,
  TAMIL_WISH,
} from "./celebration-seed";
import { FAILING_TURNSTILE_PORT, ipHash, readStore, TEST_IP_HEADER, uniqueName, useUniqueIp, waitForTurnstile } from "./forms-helpers";

const SITE = "http://localhost:3000";
const EMPTY = `http://localhost:${FAILING_TURNSTILE_PORT}`; // this server has no wishes

async function seriousAxe(page: Page) {
  const results = await new AxeBuilder({ page }).analyze();
  return results.violations
    .filter((v) => v.impact === "serious" || v.impact === "critical")
    .map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`);
}

const wishForm = (page: Page) => page.getByRole("form", { name: "Leave a wish" });
const wishList = (page: Page) => page.getByRole("list", { name: "Wishes" });

async function fillWish(page: Page, name: string, message: string, relation = "Guest") {
  const form = wishForm(page);
  await form.getByLabel("Your name").fill(name);
  await form.getByLabel(/You are/).selectOption(relation);
  await form.getByLabel("Your wish").fill(message);
}

async function submitWish(page: Page) {
  await waitForTurnstile(page);
  await wishForm(page).getByRole("button", { name: "Send my wish" }).click();
}

test.describe("guestbook", () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
  });

  test("H5 a new wish is saved as pending, the writer is thanked, and it is not listed", async ({ page }) => {
    await useUniqueIp(page);
    const name = uniqueName("Arul");
    const message = `Happy 100th! ${name}`;
    await page.goto("/guestbook");
    await expect(page.locator("h1")).toHaveText("Guestbook");
    await expect(page.getByRole("heading", { name: "Leave a wish", exact: true })).toBeVisible();
    await expect(page.locator('[data-action="guestbook"]')).toHaveCount(1); // round 1, fix 4
    await fillWish(page, name, message, "Former member");
    await submitWish(page);
    const thanks = page.getByRole("status");
    await expect(thanks).toContainText("Thank you, Arul. Your wish will appear here once a club admin approves it.");
    await expect(thanks).toBeFocused();
    // Round 1, fix 9: no form heading left above the thank-you.
    await expect(page.getByRole("heading", { name: "Leave a wish", exact: true })).toHaveCount(0);
    expect(await seriousAxe(page)).toEqual([]);

    const rows = readStore().guestbook_entries.filter((r) => r.display_name === name);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ message, relation: "Former member", status: "pending" });
    expect(JSON.stringify(rows[0])).not.toMatch(/phone|email/);

    await page.reload();
    await expect(wishList(page)).not.toContainText(name);
    await expect(page.getByRole("main")).not.toContainText(message);
  });

  test("H5 approved wishes are listed; pending and rejected ones are not; text is shown safely", async ({ page }) => {
    await page.goto("/guestbook");
    const list = wishList(page);
    const first = list.getByRole("listitem").first();
    await expect(first).toContainText(HTML_WISH.name);
    await expect(first).toContainText(HTML_WISH.message); // the tags show as text
    await expect(list.locator("script, b")).toHaveCount(0);
    await expect(list).toContainText(TAMIL_WISH.name);
    await expect(list).toContainText(TAMIL_WISH.message);
    await expect(list).toContainText("Guest");
    await expect(list).toContainText("1 Dec 2026");
    const lines = list.getByRole("listitem").filter({ hasText: MULTILINE_WISH.name });
    expect(await lines.locator("p").filter({ hasText: "First line" }).innerText()).toBe(MULTILINE_WISH.message);
    for (const hidden of [PENDING_WISH, REJECTED_WISH]) {
      await expect(page.getByRole("main")).not.toContainText(hidden.name);
      await expect(page.getByRole("main")).not.toContainText(hidden.message);
    }
    expect(await seriousAxe(page)).toEqual([]);
  });

  test("H5 the wish has a live counter and a 300 character limit", async ({ page }) => {
    const ip = await useUniqueIp(page);
    await page.goto("/guestbook");
    const form = wishForm(page);
    await expect(form.getByText("0 of 300 characters")).toBeVisible();
    await form.getByLabel("Your wish").fill("🎉".repeat(300));
    await expect(form.getByText("300 of 300 characters")).toBeVisible();
    await form.getByLabel("Your name").fill(uniqueName("Long"));
    await form.getByLabel("Your wish").fill("a".repeat(301));
    await expect(form.getByText("301 of 300 characters. Please remove 1.")).toBeVisible();
    await form.getByRole("button", { name: "Send my wish" }).click();
    const wish = form.getByLabel("Your wish");
    await expect(wish).toHaveAttribute("aria-invalid", "true");
    await expect(form.getByText(CELEBRATION_MESSAGES.wishTooLong)).toBeVisible();
    await expect(wish).toBeFocused();
    expect(await seriousAxe(page)).toEqual([]);
    expect(readStore().form_rate_limits.filter((r) => r.form === "guestbook" && r.ip_hash === ipHash(ip))).toHaveLength(0);
  });

  test("H5 empty name and wish show errors and save nothing", async ({ page }) => {
    await useUniqueIp(page);
    await page.goto("/guestbook");
    const before = readStore().guestbook_entries.length;
    await wishForm(page).getByRole("button", { name: "Send my wish" }).click();
    await expect(wishForm(page).getByRole("alert").first()).toContainText(MESSAGES.fixErrors);
    await expect(wishForm(page).getByLabel("Your name")).toHaveAttribute("aria-invalid", "true");
    await expect(wishForm(page).getByText(CELEBRATION_MESSAGES.wishRequired)).toBeVisible();
    expect(readStore().guestbook_entries.length).toBe(before);
  });

  test("H5 31st wish from one IP within 10 minutes is refused", async ({ page }) => {
    // On the fixed-clock server this IP has already sent 30 wishes in the last 10 minutes.
    await page.setExtraHTTPHeaders({ [TEST_IP_HEADER]: BUSY_IP });
    const name = uniqueName("Busy");
    await page.goto(`http://localhost:${BEFORE_PORT}/guestbook`);
    await fillWish(page, name, "One wish too many");
    await submitWish(page);
    await expect(wishForm(page).getByRole("alert")).toContainText(MESSAGES.rateLimited);
    expect(readStore(BEFORE_PORT).guestbook_entries.filter((r) => r.display_name === name)).toHaveLength(0);
  });

  test("H5 failing Turnstile and honeypot save nothing", async ({ page }) => {
    await useUniqueIp(page);
    const blocked = uniqueName("Blocked");
    await page.goto(`${EMPTY}/guestbook`);
    await fillWish(page, blocked, "Blocked wish");
    await submitWish(page);
    await expect(wishForm(page).getByRole("alert")).toContainText(MESSAGES.turnstile);
    expect(readStore(FAILING_TURNSTILE_PORT).guestbook_entries.filter((r) => r.display_name === blocked)).toHaveLength(0);

    const bot = uniqueName("Bot");
    await page.goto("/guestbook");
    await fillWish(page, bot, "Buy things");
    await page.locator('input[name="company"]').evaluate((el) => ((el as HTMLInputElement).value = "Spam Corp"));
    await submitWish(page);
    await expect(page.getByRole("status")).toContainText("Thank you, Bot.");
    expect(readStore().guestbook_entries.filter((r) => r.display_name === bot)).toHaveLength(0);
  });

  test("H6 25 approved wishes: 20 on the first page, 5 on ?page=2, without JavaScript", async ({ browser }) => {
    const context = await browser.newContext({ javaScriptEnabled: false, viewport: { width: 375, height: 812 } });
    const page = await context.newPage();
    await page.goto("/guestbook");
    const items = wishList(page).getByRole("listitem");
    await expect(items).toHaveCount(20);
    await expect(items.first()).toContainText(APPROVED[0].display_name);
    await expect(items.nth(19)).toContainText(APPROVED[19].display_name);
    const more = page.getByRole("link", { name: "Show more wishes" });
    await expect(more).toHaveAttribute("href", "/guestbook?page=2#wishes");
    await more.click();
    await expect(page).toHaveURL(/\/guestbook\?page=2(#wishes)?$/);
    await expect(items).toHaveCount(5);
    await expect(items.first()).toContainText(APPROVED[20].display_name);
    await expect(items.last()).toContainText(APPROVED[24].display_name);
    await expect(page.getByRole("link", { name: "Show more wishes" })).toHaveCount(0);
    await expect(page.getByRole("link", { name: /newest wishes/ })).toHaveAttribute("href", "/guestbook");
    await context.close();
  });

  test("H6 empty state when no wish is approved yet", async ({ page }) => {
    await page.goto(`${EMPTY}/guestbook`);
    await expect(page.getByText("Be the first to leave a wish.")).toBeVisible();
    await expect(wishList(page)).toHaveCount(0);
    expect(await seriousAxe(page)).toEqual([]);
  });

  test("H9 one H1, no horizontal scroll at 375px, both footer statements, privacy note", async ({ page }) => {
    await page.goto("/guestbook");
    await expect(page.locator("h1")).toHaveCount(1);
    const { scrollWidth, viewport } = await page.evaluate(() => ({ scrollWidth: document.documentElement.scrollWidth, viewport: window.innerWidth }));
    expect(scrollWidth).toBeLessThanOrEqual(viewport);
    const footer = (await page.getByRole("contentinfo").innerText()).replace(/\s+/g, " ");
    expect(footer).toContain(FOOTER_STATEMENT_1);
    expect(footer).toContain(FOOTER_STATEMENT_2);
    await expect(wishForm(page).getByRole("link", { name: /privacy/i })).toHaveAttribute("href", "/privacy");
    await expect(wishForm(page).getByLabel(/phone|email/i)).toHaveCount(0);
    await expect(wishForm(page).getByRole("checkbox")).toHaveCount(0);
  });

  test("H10 title, description, canonical and share image", async ({ page }) => {
    await page.goto("/guestbook");
    const meta = (sel: string) => page.locator(sel).first().getAttribute("content");
    expect(await page.title()).toMatch(/Guestbook/);
    expect((await meta('meta[name="description"]'))?.length ?? 0).toBeGreaterThan(50);
    expect(await page.locator('link[rel="canonical"]').getAttribute("href")).toBe(`${SITE}/guestbook`);
    expect(await meta('meta[property="og:image"]')).toMatch(new RegExp(`^${SITE}/`));
  });
});
