import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Locator } from "@playwright/test";
import { ROLE_BOARD_SEED as SEED } from "../src/lib/forms/backend/fake-roles";
import { RECAP_NUMBER } from "./club-seed";

/**
 * The role board (spec "PTC role board", AC1 to AC7) on the main test server:
 * fake backend, clock fixed at 11:00 AM on Wednesday 2 Dec 2026 (T_BEFORE).
 * The T360 rows come from src/lib/forms/backend/fake-roles.ts (invented
 * names): Meeting #104 on Sunday 6 Dec is upcoming and matched to a T360
 * meeting; the past recap meeting (#65, e2e/club-seed.ts) has a T360 meeting
 * on its date too, and must still show no board.
 */

const SITE = "http://localhost:3000";
const BOARD_PATH = `/meetings/${SEED.meetingNumber}`;
const WHATSAPP = "https://api.whatsapp.com/send?text=";

const board = (page: import("@playwright/test").Page) => page.getByRole("region", { name: "Roles" });
const roleItem = (region: Locator, group: string, role: string) => region.getByRole("list", { name: group }).getByRole("listitem").filter({ hasText: role });

test.describe("role board at 375px", () => {
  test.use({ viewport: { width: 375, height: 812 } });

  test("AC1 an upcoming matched meeting shows the roles by group, in order", async ({ page }) => {
    await page.goto(BOARD_PATH);
    const region = board(page);
    await expect(region).toBeVisible();
    await expect(region.getByRole("heading", { level: 2, name: "Roles" })).toBeVisible();
    await expect(region.getByRole("heading", { level: 3 })).toHaveText(["Key roles", "Speakers", "Evaluators", "TAG and support", "Other roles"]);
    await expect(region.getByRole("list", { name: "Key roles" }).getByRole("listitem")).toHaveText([
      "Toastmaster of the Day: Kavin Roles Test",
      "General Evaluator: Open",
      "Table Topics Master: Booked",
    ]);
    await expect(region.getByRole("list", { name: "TAG and support" }).getByRole("listitem")).toHaveText(["Timer: Open", "Ah Counter: Booked", "Grammarian: Open"]);
  });

  test("AC2 AC3 open roles have an Open badge; a booked role shows the site name only with consent, else Booked", async ({ page, request }) => {
    await page.goto(BOARD_PATH);
    const region = board(page);
    const open = roleItem(region, "Key roles", "General Evaluator");
    await expect(open).toHaveText("General Evaluator: Open");
    // The badge is yellow with blue text (never yellow text on white).
    const badge = open.getByText("Open", { exact: true });
    expect(await badge.evaluate((el) => [getComputedStyle(el).backgroundColor, getComputedStyle(el).color])).toEqual(["rgb(242, 223, 116)", "rgb(0, 65, 101)"]);
    await expect(roleItem(region, "Key roles", "Toastmaster of the Day")).toHaveText(`Toastmaster of the Day: ${SEED.shown.name}`);
    // Linked to a person whose profile consent is off, and not linked at all: "Booked", never a name.
    await expect(roleItem(region, "Speakers", "Prepared Speaker 1")).toHaveText("Prepared Speaker 1: Booked");
    await expect(roleItem(region, "Speakers", "Prepared Speaker 2")).toHaveText("Prepared Speaker 2: Open");
    await expect(roleItem(region, "Evaluators", "Evaluator 2")).toHaveText("Evaluator 2: Booked");
    const html = await (await request.get(BOARD_PATH)).text();
    expect(html).not.toContain(SEED.hidden.name);
    for (const t360Name of SEED.t360Names) expect(html, t360Name).not.toContain(t360Name);
  });

  test("AC2 an open extra is hidden; a booked extra shows under Other roles", async ({ page }) => {
    await page.goto(BOARD_PATH);
    const region = board(page);
    await expect(region.getByRole("list", { name: "Other roles" }).getByRole("listitem")).toHaveText(["Table Topics Speaker 1: Booked"]);
    await expect(region.getByText("Table Topics Speaker 2")).toHaveCount(0);
  });

  test("AC4 the board says when T360 was last copied, in India time", async ({ page }) => {
    await page.goto(BOARD_PATH);
    const synced = board(page).getByTestId("roles-synced");
    // 8:00 AM on 2 Dec in India, the newest good run; the refused run after it does not count.
    await expect(synced).toHaveText("From T360, updated 8:00 AM");
    await expect(synced.locator("time")).toHaveAttribute("datetime", SEED.lastGoodSync);
  });

  test("AC5 one Book a role in T360 button opens the meeting's T360 page in a new tab", async ({ page }) => {
    await page.goto(BOARD_PATH);
    const book = board(page).getByRole("link", { name: /^Book a role in T360/ });
    await expect(book).toHaveCount(1);
    await expect(book).toHaveAttribute("href", SEED.agendaUrl);
    await expect(book).toHaveAttribute("target", "_blank");
    expect(((await book.getAttribute("rel")) ?? "").split(/\s+/).sort()).toEqual(["noopener", "noreferrer"]);
  });

  test("AC6 Share open roles on WhatsApp lists the open roles, the meeting and its page; never a name", async ({ page }) => {
    await page.goto(BOARD_PATH);
    const share = board(page).getByRole("link", { name: "Share open roles on WhatsApp" });
    const href = (await share.getAttribute("href")) ?? "";
    expect(href.startsWith(WHATSAPP)).toBe(true);
    const text = decodeURIComponent(href.slice(WHATSAPP.length));
    expect(text).toContain("🎤 *Roles open for Meeting #104*");
    expect(text).toContain("📅 Sunday, 6 December 2026, 4:00 PM to 6:00 PM");
    expect(text).toContain("*Key roles*\n• General Evaluator");
    expect(text).toContain("• Prepared Speaker 2");
    expect(text).toContain(`👉 See the roles and book in T360: ${SITE}${BOARD_PATH}`);
    for (const booked of ["Toastmaster of the Day", "Prepared Speaker 1", "Table Topics Speaker 1"]) expect(text, booked).not.toContain(`• ${booked}\n`);
    for (const hidden of ["Table Topics Speaker 2", SEED.shown.name, SEED.hidden.name, ...SEED.t360Names]) expect(text, hidden).not.toContain(hidden);
    // The meeting's own wa.me share link is unchanged.
    expect((await page.getByRole("link", { name: "Share on WhatsApp", exact: true }).getAttribute("href")) ?? "").toMatch(/^https:\/\/wa\.me\/\?text=/);
  });

  test("the meeting page with the board: one H1, no serious axe violations, no sideways scroll", async ({ page }) => {
    await page.goto(BOARD_PATH);
    await expect(board(page)).toBeVisible();
    await expect(page.locator("h1")).toHaveCount(1);
    const axe = await new AxeBuilder({ page }).analyze();
    const serious = axe.violations.filter((v) => v.impact === "serious" || v.impact === "critical");
    expect(serious.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`)).toEqual([]);
    const { scrollWidth, width } = await page.evaluate(() => ({ scrollWidth: document.documentElement.scrollWidth, width: window.innerWidth }));
    expect(scrollWidth).toBeLessThanOrEqual(width);
  });
});

test("AC7 a past meeting shows no board, even with a T360 meeting on its date", async ({ page }) => {
  await page.goto(`/meetings/${RECAP_NUMBER}`);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(`Meeting #${RECAP_NUMBER}`);
  await expect(page.getByRole("region", { name: "Roles" })).toHaveCount(0);
  await expect(page.getByTestId("role-board")).toHaveCount(0);
  await expect(page.getByRole("link", { name: /Book a role in T360/ })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Share open roles on WhatsApp" })).toHaveCount(0);
});

test("AC7 an upcoming meeting with no T360 meeting on its date shows no board", async ({ page }) => {
  // The 100th Milestone Meeting (13 Dec) is not in T360 in the seed.
  const response = await page.goto("/meetings/100");
  expect(response?.status()).toBe(200);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Meeting #100");
  await expect(page.getByRole("region", { name: "Roles" })).toHaveCount(0);
  await expect(page.getByTestId("role-board")).toHaveCount(0);
});
