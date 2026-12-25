import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { FOOTER_STATEMENT_1, FOOTER_STATEMENT_2 } from "../src/content/brand";
import { DRAFT_NUMBER, HIDDEN, PAST_FIRST, PAST_LAST, RECAP, RECAP_NUMBER, SHOWN } from "./club-seed";
import { FAILING_TURNSTILE_PORT } from "./forms-helpers";

/**
 * Wave 2 club pages on the main test server (fake backend seeded from
 * e2e/club-seed.ts; milestones and FAQs come from the content seed). The
 * empty states are checked on port 3101, which has no seed file.
 */

const PAGES = ["/meetings", `/meetings/${RECAP_NUMBER}`, "/journey", "/new-to-toastmasters", "/wall-of-fame", "/testimonials", "/excom"];
const SITE = "http://localhost:3000";

test.describe("W1 every club page at 375px", () => {
  test.use({ viewport: { width: 375, height: 812 } });

  for (const path of PAGES) {
    test(`${path}: 200, one H1, no serious axe violations, no sideways scroll, footer statements`, async ({ page }) => {
      const response = await page.goto(path);
      expect(response?.status()).toBe(200);
      await expect(page.locator("h1")).toHaveCount(1);
      const axe = await new AxeBuilder({ page }).analyze();
      const serious = axe.violations.filter((v) => v.impact === "serious" || v.impact === "critical");
      expect(serious.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`)).toEqual([]);
      const { scrollWidth, width } = await page.evaluate(() => ({ scrollWidth: document.documentElement.scrollWidth, width: window.innerWidth }));
      expect(scrollWidth).toBeLessThanOrEqual(width);
      const footer = (await page.getByRole("contentinfo").innerText()).replace(/\s+/g, " ");
      expect(footer).toContain(FOOTER_STATEMENT_1);
      expect(footer).toContain(FOOTER_STATEMENT_2);
    });
  }
});

test("W1 each club page has its own title, description, canonical and share image, and is in the sitemap", async ({ page, request }) => {
  const titles = new Set<string>();
  const descriptions = new Set<string>();
  for (const path of PAGES) {
    await page.goto(path);
    const title = await page.title();
    const description = (await page.locator('meta[name="description"]').getAttribute("content")) ?? "";
    expect(title, path).toMatch(/Pallikaranai Toastmasters Club/);
    expect(description.length, path).toBeGreaterThan(40);
    titles.add(title);
    descriptions.add(description);
    expect(await page.locator('link[rel="canonical"]').getAttribute("href"), path).toBe(`${SITE}${path}`);
    expect(await page.locator('meta[property="og:image"]').first().getAttribute("content"), path).toMatch(new RegExp(`^${SITE}/`));
  }
  expect(titles.size).toBe(PAGES.length);
  expect(descriptions.size).toBe(PAGES.length);

  const xml = await (await request.get("/sitemap.xml")).text();
  for (const path of PAGES) expect(xml, path).toContain(`<loc>${SITE}${path}</loc>`);
  expect(xml).not.toContain(`/meetings/${DRAFT_NUMBER}<`);
});

test("W1 unknown and draft meeting numbers are a real 404 and never show the draft", async ({ page }) => {
  for (const path of [`/meetings/${DRAFT_NUMBER}`, "/meetings/99999", "/meetings/abc", "/meetings/0"]) {
    const response = await page.goto(path);
    expect(response?.status(), path).toBe(404);
    await expect(page.getByRole("heading", { level: 1 })).toContainText(/can.t find that page/i);
    expect(await page.content()).not.toContain("Draft theme must stay hidden");
  }
  expect(await (await page.request.get("/meetings")).text()).not.toContain(`Meeting #${DRAFT_NUMBER}`);
});

test("P1 /meetings lists upcoming meetings soonest first with a guest link, and past ones newest first", async ({ page }) => {
  await page.goto("/meetings");
  const upcoming = page.getByRole("list", { name: "Upcoming meetings" }).getByRole("listitem");
  await expect(upcoming.first()).toContainText("Meeting #104");
  await expect(upcoming.first()).toContainText("Theme to be announced");
  await expect(upcoming.first().getByRole("link", { name: /Visit as a guest/ })).toHaveAttribute("href", "/visit");
  const past = page.getByRole("list", { name: "Past meetings" }).getByRole("listitem");
  await expect(past).toHaveCount(20);
  await expect(past.first()).toContainText(`Meeting #${PAST_LAST}`);
  await expect(past.first().getByRole("link")).toHaveAttribute("href", `/meetings/${PAST_LAST}`);
});

test("W4 past meetings page without JavaScript, 20 per page", async ({ browser }) => {
  const context = await browser.newContext({ javaScriptEnabled: false, viewport: { width: 375, height: 812 } });
  const page = await context.newPage();
  await page.goto("/meetings");
  await expect(page.getByText("Page 1 of 2")).toBeVisible();
  await page.getByRole("link", { name: "Older meetings" }).click();
  await expect(page).toHaveURL(/\/meetings\?page=2/);
  const past = page.getByRole("list", { name: "Past meetings" }).getByRole("listitem");
  await expect(past).toHaveCount(PAST_LAST - PAST_FIRST + 1 - 20);
  await expect(past.last()).toContainText(`Meeting #${PAST_FIRST}`);
  await expect(page.getByRole("heading", { level: 2, name: "Past meetings, page 2" })).toBeVisible();
  await page.getByRole("link", { name: "Newer meetings" }).click();
  await expect(page.getByRole("list", { name: "Past meetings" }).getByRole("listitem").first()).toContainText(`Meeting #${PAST_LAST}`);
  await page.goto("/meetings?page=9");
  await expect(page.getByText("There are no more past meetings to show.")).toBeVisible();
  await context.close();
});

test("P2 a recap shows the details, agenda, public award winners, recap, share link and neighbours; no Event JSON-LD", async ({ page }) => {
  await page.goto(`/meetings/${RECAP_NUMBER}`);
  const main = page.getByRole("main");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(`Meeting #${RECAP_NUMBER}`);
  await expect(main).toContainText(RECAP.theme);
  await expect(main).toContainText("16 November 2025");
  await expect(main).toContainText("Little Millennium Preschool, Pallikaranai");
  const agenda = page.getByRole("region", { name: "Agenda" }).getByRole("listitem");
  await expect(agenda).toHaveCount(3);
  await expect(agenda.first()).toContainText("Opening");
  await expect(agenda.first()).toContainText("Sergeant at Arms");
  await expect(page.getByRole("region", { name: "Awards at this meeting" })).toContainText("Best Speaker");
  await expect(page.getByRole("region", { name: "Awards at this meeting" })).toContainText(SHOWN.name);
  await expect(main).toContainText("Test recap second line.");
  const share = page.getByRole("link", { name: "Share on WhatsApp" });
  const href = (await share.getAttribute("href")) ?? "";
  expect(href.startsWith("https://wa.me/?text=")).toBe(true);
  expect(decodeURIComponent(href)).toContain(`${SITE}/meetings/${RECAP_NUMBER}`);
  const others = page.getByRole("navigation", { name: "Other meetings" });
  await expect(others.getByRole("link", { name: /Previous: Meeting #64/ })).toHaveAttribute("href", "/meetings/64");
  await expect(others.getByRole("link", { name: /Next: Meeting #104/ })).toHaveAttribute("href", "/meetings/104");
  const ld = await page.locator('script[type="application/ld+json"]').allTextContents();
  expect(ld.map((s) => JSON.parse(s)).filter((d) => d["@type"] === "Event")).toEqual([]);
  // no photos yet, so no gallery link
  await expect(page.getByRole("link", { name: /^See (all \d+ photos|the photo)$/ })).toHaveCount(0);
});

test("P2 an upcoming meeting has Event JSON-LD and a guest link", async ({ page }) => {
  await page.goto("/meetings/104");
  await expect(page.getByRole("main")).toContainText("Theme to be announced");
  await expect(page.getByRole("main").getByRole("link", { name: "Visit as a guest" }).first()).toHaveAttribute("href", "/visit");
  const ld = (await page.locator('script[type="application/ld+json"]').allTextContents()).map((s) => JSON.parse(s));
  const event = ld.find((d) => d["@type"] === "Event");
  expect(event?.startDate).toBe("2026-12-06T16:00:00+05:30");
  expect(event?.url).toBe(`${SITE}/meetings/104`);
});

test("W2 a person without consent never appears; phone and email only with their switches", async ({ request }) => {
  const digits = (p: string) => p.replace(/\D/g, "").slice(-10);
  for (const path of ["/wall-of-fame", "/testimonials", "/excom", `/meetings/${RECAP_NUMBER}`, "/"]) {
    const html = await (await request.get(path)).text();
    expect(html, path).not.toContain(HIDDEN.name);
    expect(html, path).not.toContain(HIDDEN.email);
    expect(html.replace(/\s+/g, ""), path).not.toContain(digits(HIDDEN.phone));
    expect(html, path).not.toContain(SHOWN.email);
    expect(html, path).not.toContain("Unpublished Award Test");
    expect(html, path).not.toContain("Test quote without consent.");
  }
  const excom = await (await request.get("/excom")).text();
  expect(excom).toContain(SHOWN.name);
  expect(excom).toContain(`tel:+91${digits(SHOWN.phone)}`);
  expect(await (await request.get("/testimonials")).text()).toContain("Test quote from a member who said yes.");
});

test("P5 and W4 the wall of fame groups awards and its filter works without JavaScript", async ({ browser }) => {
  const context = await browser.newContext({ javaScriptEnabled: false });
  const page = await context.newPage();
  await page.goto("/wall-of-fame");
  for (const name of ["Meeting awards", "Contests", "Pathways"]) await expect(page.getByRole("heading", { level: 3, name })).toBeVisible();
  const meetingGroup = page.getByRole("region", { name: "Meeting awards" });
  await expect(meetingGroup).toContainText("Best Speaker");
  await expect(meetingGroup.getByRole("link", { name: `Meeting #${RECAP_NUMBER}` })).toHaveAttribute("href", `/meetings/${RECAP_NUMBER}`);
  await page.getByRole("navigation", { name: "Show awards" }).getByRole("link", { name: "Contests" }).click();
  await expect(page).toHaveURL(/type=contest/);
  await expect(page.getByRole("heading", { level: 3, name: "Contests" })).toBeVisible();
  await expect(page.getByRole("heading", { level: 3, name: "Meeting awards" })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Contests" })).toHaveAttribute("aria-current", "page");
  await expect(page.getByRole("main")).toContainText("Test Contest Winner");
  await context.close();
});

test("winners saved after the vote are on the wall of fame by themselves, and once on the meeting page", async ({ page }) => {
  const number = RECAP_NUMBER - 1;
  await page.goto("/wall-of-fame");
  const card = page.getByRole("region", { name: "Meeting awards" }).getByRole("listitem").filter({ hasText: "Best Table Topics Speaker" });
  await expect(card).toHaveCount(1);
  await expect(card).toContainText(SHOWN.name);
  await expect(card.getByRole("link", { name: `Meeting #${number}` })).toHaveAttribute("href", `/meetings/${number}`);
  // a fresh load: after a click the router keeps the wall in the page, hidden
  await page.goto(`/meetings/${number}`);
  await expect(page.getByTestId("meeting-recap")).toContainText(SHOWN.name);
  await expect(page.getByRole("main").getByText("Best Table Topics Speaker")).toHaveCount(1);
  await expect(page.getByRole("main")).not.toContainText(HIDDEN.name);
});

test("P7 ExCom: newest term first, officers in the standard order", async ({ page }) => {
  await page.goto("/excom");
  await expect(page.getByRole("heading", { level: 2 }).first()).toHaveText("ExCom 2026-27");
  await expect(page.getByRole("heading", { level: 2, name: "Earlier term: 2025-26" })).toBeVisible();
  await expect(page.getByRole("heading", { level: 2, name: "Contact the club" })).toBeVisible();
  await expect(page.getByRole("main")).toContainText("TM Guru R");
});

test("W5 the journey is an ordered list in India date format, charter first, and the 100th links to /100", async ({ page }) => {
  await page.goto("/journey");
  const list = page.getByRole("list", { name: /Club milestones/ });
  expect(await list.evaluate((el) => el.tagName)).toBe("OL");
  const items = list.getByRole("listitem");
  await expect(items.first()).toContainText("1 October 2024");
  await expect(items.first()).toContainText("Club chartered");
  const last = items.last();
  await expect(last).toContainText("13 December 2026");
  await expect(last).toContainText("100th Milestone Meeting");
  await expect(last.getByRole("link")).toHaveAttribute("href", "/100");
  await expect(list.getByText("22 February 2026")).toBeVisible();
  // R1: only approved facts; the Evaluation contest date is a visible placeholder
  await expect(items.nth(1)).toContainText("Club contests");
  const evaluation = items.filter({ hasText: "Club Evaluation contest" });
  await expect(evaluation).toContainText("Date to be confirmed");
  await expect(evaluation.locator("time")).toHaveCount(0);
  await expect(list).not.toContainText("30 August 2026");
});

test("W6 the FAQ opens with the keyboard and its JSON-LD lists only answered questions", async ({ page }) => {
  await page.goto("/new-to-toastmasters");
  const faqs = page.getByRole("main").locator("summary");
  const first = faqs.first();
  await first.focus();
  await expect(first).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByText("Each meeting runs two hours.")).toBeVisible();
  await page.keyboard.press("Tab");
  await expect(faqs.nth(1)).toBeFocused();
  await page.keyboard.press(" ");
  await expect(page.getByText("Please arrive by 3:45 PM.").first()).toBeVisible();
  await page.getByText("What does membership cost?").click();
  await expect(page.locator("details", { hasText: "What does membership cost?" }).getByText("Answer coming soon")).toBeVisible();
  const ld = (await page.locator('script[type="application/ld+json"]').allTextContents()).map((s) => JSON.parse(s));
  const faq = ld.find((d) => d["@type"] === "FAQPage");
  expect(faq.mainEntity.map((q: { name: string }) => q.name)).toEqual(["What happens at a meeting?", "When and where do you meet?"]);
  expect(JSON.stringify(faq)).not.toContain("coming soon");
  await expect(page.getByRole("link", { name: "About Toastmasters International" })).toHaveAttribute("href", /toastmasters\.org/);
});

// Only the pages rendered per request: 3101 shares the build, and its prerendered
// pages (/testimonials, /excom) were made from the seeded build. Their empty
// lists are covered by the unit tests of the getters (src/lib/content/club.test.ts).
test.describe("empty states (server with no seed rows)", () => {
  test.use({ baseURL: `http://localhost:${FAILING_TURNSTILE_PORT}` });

  test("each list says what is coming and offers a next step", async ({ page }) => {
    await page.goto("/wall-of-fame");
    await expect(page.getByText("No meeting awards are listed yet.")).toBeVisible();
    await expect(page.getByText("No contest results are listed yet.")).toBeVisible();
    await expect(page.getByText("No Pathways achievements are listed yet.")).toBeVisible();
    await expect(page.getByRole("link", { name: "Come to a meeting and cheer the next winners" }).first()).toHaveAttribute("href", "/visit");
    await page.goto("/meetings");
    await expect(page.getByText("Recaps of past meetings will appear here after each meeting.")).toBeVisible();
  });
});
