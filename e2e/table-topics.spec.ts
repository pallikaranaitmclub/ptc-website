import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { TABLE_TOPICS } from "../src/content/table-topics";
import { T_BEFORE } from "./celebration-seed";

const SITE = "http://localhost:3000";

const topic = (page: Page) => page.getByTestId("table-topic");
const timer = (page: Page) => page.getByRole("timer");
const card = (page: Page) => page.getByTestId("timing-card");

async function seriousAxe(page: Page) {
  const results = await new AxeBuilder({ page }).analyze();
  return results.violations
    .filter((v) => v.impact === "serious" || v.impact === "critical")
    .map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`);
}

test.describe("/table-topics", () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
  });

  test("TT1 explains Table Topics, shows a topic, one H1, no sideways scroll, no serious axe issues", async ({ page }) => {
    await page.goto("/table-topics");
    await expect(page.locator("h1")).toHaveCount(1);
    await expect(page.locator("h1")).toHaveText("Table Topics practice");
    const main = page.getByRole("main");
    await expect(main).toContainText("impromptu");
    await expect(main).toContainText("1 to 2 minutes");
    await expect(main).toContainText("a question you have not seen");
    expect(TABLE_TOPICS).toContain((await topic(page).innerText()).trim());
    await expect(timer(page)).toHaveText("0:00");
    await expect(card(page)).toContainText("No card yet");
    const { scrollWidth, viewport } = await page.evaluate(() => ({ scrollWidth: document.documentElement.scrollWidth, viewport: window.innerWidth }));
    expect(scrollWidth).toBeLessThanOrEqual(viewport);
    expect(await seriousAxe(page)).toEqual([]);
  });

  test("TT2 Give me a topic shows a new topic without a reload and starts the timer; green, amber and red say so in words", async ({ page }) => {
    await page.clock.install({ time: new Date(T_BEFORE) });
    await page.goto("/table-topics");
    const first = (await topic(page).innerText()).trim();
    await page.getByRole("link", { name: "Give me a topic" }).click();
    await expect(topic(page)).not.toHaveText(first);
    expect(TABLE_TOPICS).toContain((await topic(page).innerText()).trim());
    await expect(page).toHaveURL(/\/table-topics$/);
    await expect(page.getByRole("button", { name: "Pause" })).toBeVisible();

    // Screen readers hear each card once, politely; the running time is not announced.
    const announce = page.getByTestId("timing-announcement");
    await expect(announce).toHaveAttribute("aria-live", "polite");
    await expect(announce).toHaveText("");
    expect((await timer(page).getAttribute("aria-live")) ?? "").not.toMatch(/polite|assertive/);

    await page.clock.runFor(59_000);
    await expect(timer(page)).toHaveText("0:59");
    await expect(card(page)).toContainText("No card yet");
    await expect(announce).toHaveText("");
    await page.clock.runFor(1_000);
    await expect(timer(page)).toHaveText("1:00");
    await expect(card(page)).toHaveAttribute("data-signal", "green");
    await expect(card(page)).toContainText("Green: you may finish");
    await expect(announce).toHaveText("Green: you may finish");
    await page.clock.runFor(30_000);
    await expect(card(page)).toHaveAttribute("data-signal", "amber");
    await expect(card(page)).toContainText("Amber");
    await expect(announce).toHaveText("Amber");
    await page.clock.runFor(30_000);
    await expect(card(page)).toHaveAttribute("data-signal", "red");
    await expect(card(page)).toContainText("Red: wrap up now");
    await expect(announce).toHaveText("Red: wrap up now");
    // After the red card the time keeps counting.
    await page.clock.runFor(15_000);
    await expect(timer(page)).toHaveText("2:15");
    await expect(card(page)).toContainText("Red: wrap up now");
  });

  test("TT3 Start, Pause and Reset", async ({ page }) => {
    await page.clock.install({ time: new Date(T_BEFORE) });
    await page.goto("/table-topics");
    await page.getByRole("button", { name: "Start" }).click();
    await page.clock.runFor(10_000);
    await expect(timer(page)).toHaveText("0:10");
    await page.getByRole("button", { name: "Pause" }).click();
    await page.clock.runFor(10_000);
    await expect(timer(page)).toHaveText("0:10");
    await page.getByRole("button", { name: "Start" }).click();
    await page.clock.runFor(65_000);
    await expect(timer(page)).toHaveText("1:15");
    await expect(card(page)).toHaveAttribute("data-signal", "green");
    await page.getByRole("button", { name: "Reset" }).click();
    await expect(timer(page)).toHaveText("0:00");
    await expect(card(page)).toHaveAttribute("data-signal", "none");
    await expect(page.getByRole("button", { name: "Start" })).toBeVisible();
    await page.clock.runFor(5_000);
    await expect(timer(page)).toHaveText("0:00");
  });

  test("TT4 without JavaScript: the server picks a topic and the button is a link to another topic's page", async ({ browser }) => {
    const context = await browser.newContext({ javaScriptEnabled: false });
    const page = await context.newPage();
    await page.goto("/table-topics");
    expect(TABLE_TOPICS).toContain((await topic(page).innerText()).trim());
    await page.goto("/table-topics/5");
    await expect(topic(page)).toHaveText(TABLE_TOPICS[4]);
    expect(await page.locator('link[rel="canonical"]').getAttribute("href")).toBe(`${SITE}/table-topics`);
    const link = page.getByRole("link", { name: "Give me a topic" });
    const href = (await link.getAttribute("href")) ?? "";
    expect(href).toMatch(/^\/table-topics\/\d+$/);
    expect(href).not.toBe("/table-topics/5");
    await link.click();
    await expect(page).toHaveURL(new RegExp(`${href}$`));
    await expect(topic(page)).toHaveText(TABLE_TOPICS[Number(href.split("/").at(-1)) - 1]);
    // The timer needs JavaScript, so its buttons are hidden and a note says how to time yourself.
    await expect(page.getByRole("button", { name: "Start" })).toBeHidden();
    // (Playwright's text search skips <noscript>, so read the rendered text.)
    expect(await page.getByRole("main").innerText()).toContain("The timer needs JavaScript.");
    // Only topics 1 to 50 exist.
    for (const path of ["/table-topics/51", "/table-topics/0", "/table-topics/abc"]) {
      expect((await page.goto(path))?.status(), path).toBe(404);
    }
    await context.close();
  });

  test("TT5 under reduced motion a new topic does not animate", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/table-topics");
    await page.getByRole("link", { name: "Give me a topic" }).click();
    expect(await topic(page).evaluate((el) => getComputedStyle(el).animationName)).toBe("none");
  });

  test("TT6 title, description, canonical and the sitemap", async ({ page, request }) => {
    await page.goto("/table-topics");
    expect(await page.title()).toContain("Table Topics practice");
    expect(((await page.locator('meta[name="description"]').getAttribute("content")) ?? "").length).toBeGreaterThan(50);
    expect(await page.locator('link[rel="canonical"]').getAttribute("href")).toBe(`${SITE}/table-topics`);
    const xml = await (await request.get("/sitemap.xml")).text();
    expect(xml).toContain(`<loc>${SITE}/table-topics</loc>`);
  });

  test("TT7 linked from /visit, /new-to-toastmasters, the More menu and the footer", async ({ page }) => {
    await page.goto("/visit");
    await expect(page.getByRole("main").getByRole("link", { name: "Try a practice Table Topic" })).toHaveAttribute("href", "/table-topics");
    await page.goto("/new-to-toastmasters");
    await expect(page.getByRole("main").locator('a[href="/table-topics"]').first()).toBeVisible();
    await expect(page.getByRole("contentinfo").getByRole("link", { name: "Table Topics practice" })).toHaveAttribute("href", "/table-topics");
    await page.setViewportSize({ width: 1280, height: 900 });
    const nav = page.getByRole("navigation", { name: "Main" });
    await nav.getByText("More", { exact: true }).click();
    await nav.getByRole("link", { name: "Table Topics practice", exact: true }).click();
    await expect(page).toHaveURL(/\/table-topics$/);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Table Topics practice");
  });
});
