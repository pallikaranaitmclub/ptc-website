import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { FOOTER_STATEMENT_1, FOOTER_STATEMENT_2 } from "../src/content/brand";
import { MESSAGES } from "../src/lib/forms/fields";
import { CELEBRATION_MESSAGES } from "../src/lib/forms/celebration-fields";
import { APPROVED, BEFORE_PORT, DURING_PORT, T_BEFORE, T_DURING, T_ONE_MINUTE_BEFORE, HTML_WISH } from "./celebration-seed";
import { FAILING_TURNSTILE_PORT, ipHash, pinBrowserClock, readStore, uniqueName, useUniqueIp, waitForTurnstile } from "./forms-helpers";

const BEFORE = `http://localhost:${BEFORE_PORT}`;
const DURING = `http://localhost:${DURING_PORT}`;
const ADDRESS = "9-29, 5th Cross Street, Kamakoti Nagar, Pallikaranai, Chennai 600100";
const TBA = "To be announced";

async function seriousAxe(page: Page) {
  const results = await new AxeBuilder({ page }).analyze();
  return results.violations
    .filter((v) => v.impact === "serious" || v.impact === "critical")
    .map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`);
}

async function countdownText(page: Page) {
  return (await page.getByRole("timer").innerText()).replace(/\s+/g, " ").trim();
}

const rsvpForm = (page: Page) => page.getByRole("form", { name: "RSVP" });

/**
 * Round 1, fix 10: the club's meeting count is not confirmed, so the site
 * never says "100 meetings" or "100th meeting"; only the approved name
 * "100th Milestone Meeting". Returns any offending phrases in the main content
 * and the meta description.
 */
async function unconfirmedCountText(page: Page): Promise<string[]> {
  const main = (await page.getByRole("main").innerText()).replace(/\s+/g, " ");
  const meta = (await page.locator('meta[name="description"]').getAttribute("content")) ?? "";
  return [...`${main} ${meta}`.matchAll(/100 meetings|100th meeting|meetings since|since it was chartered/gi)].map((m) => m[0]);
}

async function fillRsvp(page: Page, name: string, party = "3", type: "Member" | "Guest" = "Guest") {
  const form = rsvpForm(page);
  await form.getByLabel("Full name").fill(name);
  await form.getByLabel(/Mobile number/).fill("90000 00003");
  await form.getByLabel(/Email/).fill("rsvp@example.com");
  await form.getByRole("radio", { name: type }).check();
  await form.getByLabel(/Number attending/).selectOption(party);
  await form.getByRole("checkbox", { name: /I agree that the club may contact me/ }).check();
}

async function submitRsvp(page: Page) {
  await waitForTurnstile(page);
  await rsvpForm(page).getByRole("button", { name: "Send my RSVP" }).click();
}

test.describe("/100 before the meeting", () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
  });

  test("H1 shows the name, date, time, venue, countdown, RSVP form and marked placeholders", async ({ page }) => {
    await page.clock.setFixedTime(new Date(T_BEFORE));
    await page.goto(`${BEFORE}/100`);
    await expect(page.locator("h1")).toHaveCount(1);
    await expect(page.locator("h1")).toHaveText("100th Milestone Meeting");
    const main = (await page.getByRole("main").innerText()).replace(/\s+/g, " ");
    for (const s of ["Sunday, 13 December 2026", "Little Millennium Preschool, Pallikaranai", ADDRESS]) {
      expect(main).toContain(s);
    }
    // The meeting's own time (3:45 PM to 6:00 PM), not the weekly 4:00 PM to 6:00 PM.
    const flat = async (role: "list" | "region", name: string) => (await page.getByRole(role, { name }).innerText()).replace(/\s+/g, " ");
    expect(await flat("list", "When and where")).toContain("3:45 PM to 6:00 PM (India time)");
    const expectLine = await flat("region", "What to expect");
    expect(expectLine).toContain("At our usual Sunday venue, Little Millennium Preschool, Pallikaranai, from 3:45 PM to 6:00 PM.");
    // The usual "arrive by 3:45 PM" is not earlier than this meeting's start, so it is not said.
    expect(expectLine).not.toMatch(/arrive by|usual time|4:00 PM/i);
    expect(await page.locator('meta[name="description"]').getAttribute("content")).toContain("3:45 PM to 6:00 PM");
    // The weekly invitation keeps the regular Sunday schedule.
    expect(await flat("region", "Join us on a Sunday")).toContain("We meet every Sunday, 4:00 PM to 6:00 PM");
    expect(await countdownText(page)).toMatch(/11 days 4 hours 45 minutes/);
    await expect(rsvpForm(page)).toBeVisible();
    await expect(page.getByRole("link", { name: /Add to calendar/ }).first()).toHaveAttribute("href", "/100/calendar");
    await expect(page.getByRole("link", { name: /Leave a wish/ }).first()).toHaveAttribute("href", "/guestbook");

    // Theme, agenda and chief guests are not announced: each is visibly marked.
    for (const id of ["theme", "agenda", "chief-guests"]) {
      const block = page.locator(`[data-placeholder="${id}"]`);
      await expect(block).toBeVisible();
      await expect(block.getByText(TBA).first()).toBeVisible();
    }
    await expect(page.locator('[data-placeholder="chief-guests"] img')).toHaveCount(0);
    expect(await seriousAxe(page)).toEqual([]);
  });

  test("H8 the server sends the right countdown in the HTML, so nothing jumps on load", async ({ browser }) => {
    const context = await browser.newContext({ javaScriptEnabled: false });
    const page = await context.newPage();
    await page.goto(`${BEFORE}/100`);
    expect(await countdownText(page)).toMatch(/11 days 4 hours 45 minutes/);
    await expect(rsvpForm(page)).toBeVisible();
    await context.close();
  });

  test("H8 no layout shift while the page loads and the countdown ticks", async ({ page }) => {
    await page.clock.install({ time: new Date(T_BEFORE) });
    await page.addInitScript(() => {
      (window as unknown as { __shifts: unknown[] }).__shifts = [];
      new PerformanceObserver((list) => {
        for (const e of list.getEntries() as (PerformanceEntry & { value: number; hadRecentInput: boolean; sources?: { node?: Node }[] })[]) {
          if (!e.hadRecentInput) {
            (window as unknown as { __shifts: unknown[] }).__shifts.push({
              value: e.value,
              at: Math.round(e.startTime),
              nodes: (e.sources ?? []).map((s) =>
                s.node instanceof Element ? s.node.outerHTML.slice(0, 80) : `${s.node?.nodeName} "${s.node?.textContent}" in ${s.node?.parentElement?.outerHTML.slice(0, 120)}`,
              ),
            });
          }
        }
      }).observe({ type: "layout-shift", buffered: true });
    });
    await page.goto(`${BEFORE}/100`);
    await page.waitForLoadState("load");
    await page.evaluate(() => document.fonts.ready);
    expect(await countdownText(page)).toMatch(/11 days 4 hours 45 minutes/);
    await page.clock.runFor(61_000);
    await expect(page.getByRole("timer")).toContainText("44 minutes");
    await page.clock.runFor(60_000);
    await expect(page.getByRole("timer")).toContainText("43 minutes");
    const shifts = await page.evaluate(() => (window as unknown as { __shifts: { value: number }[] }).__shifts);
    expect(shifts).toEqual([]);
  });

  test("H8 under reduced motion the countdown is worked out once from the visitor's clock and does not tick", async ({ page }) => {
    // Round 1, fix 12: the visitor's clock is 10 minutes ahead of the server's cached value.
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.clock.install({ time: new Date(Date.parse(T_BEFORE) + 10 * 60_000) });
    await page.goto(`${BEFORE}/100`);
    await expect(page.getByRole("timer")).toContainText("11 days 4 hours 35 minutes");
    await page.clock.runFor(125_000);
    expect(await countdownText(page)).toMatch(/11 days 4 hours 35 minutes/);
  });

  test("H8 without reduced motion the countdown uses the visitor's clock and ticks each minute", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await page.clock.install({ time: new Date(Date.parse(T_BEFORE) + 10 * 60_000) });
    await page.goto(`${BEFORE}/100`);
    await expect(page.getByRole("timer")).toContainText("11 days 4 hours 35 minutes");
    await page.clock.runFor(60_000);
    await expect(page.getByRole("timer")).toContainText("11 days 4 hours 34 minutes");
  });

  test("H9 no horizontal scroll at 375px and both footer statements", async ({ page }) => {
    await pinBrowserClock(page, T_BEFORE);
    await page.goto(`${BEFORE}/100`);
    const { scrollWidth, viewport } = await page.evaluate(() => ({ scrollWidth: document.documentElement.scrollWidth, viewport: window.innerWidth }));
    expect(scrollWidth).toBeLessThanOrEqual(viewport);
    const footer = (await page.getByRole("contentinfo").innerText()).replace(/\s+/g, " ");
    expect(footer).toContain(FOOTER_STATEMENT_1);
    expect(footer).toContain(FOOTER_STATEMENT_2);
  });
});

test.describe("/100 during and after (H2)", () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
  });

  test("a page loaded at 3:44 PM switches to Happening now at 3:45 PM and to the recap at 6:00 PM, without a reload", async ({ page }) => {
    await page.clock.install({ time: new Date(T_ONE_MINUTE_BEFORE) });
    await page.goto(`${BEFORE}/100`);
    await expect(page.getByRole("timer")).toContainText("0 days 0 hours 1 minute");
    await expect(rsvpForm(page)).toBeVisible();
    const marker = await page.evaluate(() => ((window as unknown as { __sameDocument: number }).__sameDocument = 1));

    await page.clock.runFor(61_000);
    await expect(page.getByRole("heading", { name: "Happening now" })).toBeVisible();
    await expect(page.getByText(/^On now, until 6:00\sPM$/)).toBeVisible();
    await expect(rsvpForm(page)).toHaveCount(0);
    await expect(page.getByRole("timer")).toHaveCount(0);
    const main = (await page.getByRole("main").innerText()).replace(/\s+/g, " ");
    expect(main).toContain(CELEBRATION_MESSAGES.rsvpClosed);
    expect(main).toContain("Little Millennium Preschool, Pallikaranai");
    await expect(page.getByRole("link", { name: /directions/i }).first()).toHaveAttribute("href", /google\.com\/maps\/dir/);
    await expect(page.getByRole("main").getByRole("link", { name: /guestbook|wish/i }).first()).toHaveAttribute("href", "/guestbook");
    expect(await seriousAxe(page)).toEqual([]);

    await page.clock.runFor(134 * 60_000); // 5:59 PM: still on
    await expect(page.getByRole("heading", { name: "Happening now" })).toBeVisible();
    await page.clock.runFor(60_000); // 6:00 PM: the meeting has ended
    await expect(page.getByRole("heading", { name: "Thank you for celebrating our 100th Milestone Meeting with us" })).toBeVisible();
    expect(await unconfirmedCountText(page)).toEqual([]); // round 1, fix 10
    await expect(rsvpForm(page)).toHaveCount(0);
    await expect(page.getByRole("heading", { name: "Happening now" })).toHaveCount(0);
    await expect(page.locator('[data-placeholder="photos"]').getByText(/Photos/).first()).toBeVisible();
    const wishes = page.getByRole("list", { name: "Latest wishes" });
    await expect(wishes.getByRole("listitem").first()).toContainText(HTML_WISH.message);
    await expect(wishes.locator("script, b")).toHaveCount(0);
    await expect(page.getByRole("main").getByRole("link", { name: "Visit as a guest" }).last()).toHaveAttribute("href", "/visit");
    expect(await page.evaluate(() => (window as unknown as { __sameDocument?: number }).__sameDocument)).toBe(marker);
    expect(await seriousAxe(page)).toEqual([]);
    expect(APPROVED.length).toBe(25);
  });
});

test.describe("RSVP (H3, H4)", () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    // The browser thinks it is T_BEFORE whatever the real date (see pinBrowserClock).
    await pinBrowserClock(page, T_BEFORE);
  });

  test("H3 happy path saves once, thanks with the number, offers calendar and WhatsApp", async ({ page, request }) => {
    const ip = await useUniqueIp(page);
    const name = uniqueName("Meena");
    await page.goto(`${BEFORE}/100`);
    await expect(page.getByRole("heading", { name: "RSVP", exact: true })).toBeVisible();
    await expect(page.locator('[data-action="rsvp"]')).toHaveCount(1); // round 1, fix 4
    await fillRsvp(page, name, "3", "Guest");
    await submitRsvp(page);
    const thanks = page.getByRole("status");
    await expect(thanks).toContainText("Thank you, Meena. We have saved 3 places for the 100th Milestone Meeting.");
    expect((await thanks.innerText()).replace(/\s+/g, " ")).toContain("See you on Sunday, 13 December 2026, 3:45 PM to 6:00 PM, at Little Millennium Preschool, Pallikaranai.");
    await expect(thanks).toBeFocused();
    // Round 1, fix 9: no form heading or intro left above the thank-you.
    await expect(page.getByRole("heading", { name: "RSVP", exact: true })).toHaveCount(0);
    await expect(page.getByRole("main")).not.toContainText("Tell us you are coming, and how many people are with you");

    const store = readStore(BEFORE_PORT);
    const rows = store.rsvps.filter((r) => r.full_name === name);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ phone: "+91 90000 00003", email: "rsvp@example.com", attendee_type: "guest", party_size: 3 });
    expect(store.form_rate_limits.filter((r) => r.ip_hash === ipHash(ip) && r.form === "rsvp")).toHaveLength(1);
    expect(JSON.stringify(store)).not.toContain(ip);
    expect(store.outbox.filter((m) => m.text.includes(name))).toHaveLength(0); // no email alert for RSVPs

    const wa = thanks.getByRole("link", { name: /WhatsApp/ });
    const waUrl = new URL((await wa.getAttribute("href")) ?? "");
    expect(waUrl.origin + waUrl.pathname).toBe("https://wa.me/919159981834");
    expect(waUrl.searchParams.get("text")).toContain("100th Milestone Meeting");

    const cal = thanks.getByRole("link", { name: /Add to calendar/ });
    const res = await request.get(`${BEFORE}${await cal.getAttribute("href")}`);
    expect(res.status()).toBe(200);
    expect(res.headers()["content-type"]).toContain("text/calendar");
    const ics = (await res.text()).replace(/\r\n /g, "");
    expect(ics).toContain("DTSTART:20261213T101500Z");
    expect(ics).toContain("DTEND:20261213T123000Z");
    expect(/LOCATION:(.*)\r\n/.exec(ics)?.[1].replace(/\\,/g, ",")).toContain(ADDRESS);
    expect(await seriousAxe(page)).toEqual([]);
  });

  test("H3 one person: says 1 place", async ({ page }) => {
    await useUniqueIp(page);
    await page.goto(`${BEFORE}/100`);
    await fillRsvp(page, uniqueName("Solo"), "1", "Member");
    await submitRsvp(page);
    await expect(page.getByRole("status")).toContainText("We have saved 1 place for the 100th Milestone Meeting.");
  });

  test("H4 validation errors are linked to inputs, nothing is saved, no serious axe issues", async ({ page }) => {
    const ip = await useUniqueIp(page);
    await page.goto(`${BEFORE}/100`);
    const form = rsvpForm(page);
    await form.getByLabel(/Mobile number/).fill("12345");
    await form.getByRole("button", { name: "Send my RSVP" }).click();
    await expect(form.getByRole("alert").first()).toContainText(MESSAGES.fixErrors);
    const expectError = async (label: RegExp | string, message: string) => {
      const input = form.getByLabel(label);
      await expect(input).toHaveAttribute("aria-invalid", "true");
      const ids = ((await input.getAttribute("aria-describedby")) ?? "").split(" ");
      const texts = await Promise.all(ids.map((id) => page.locator(`[id="${id}"]`).innerText()));
      expect(texts.join(" ")).toContain(message);
    };
    await expectError("Full name", MESSAGES.nameRequired);
    await expectError(/Mobile number/, MESSAGES.phoneInvalid);
    await expectError(/I agree that the club may contact me/, CELEBRATION_MESSAGES.rsvpConsent);
    await expect(form.getByText(CELEBRATION_MESSAGES.attendeeType)).toBeVisible();
    await expect(form.getByLabel("Full name")).toBeFocused();
    expect(await seriousAxe(page)).toEqual([]);
    expect(readStore(BEFORE_PORT).form_rate_limits.filter((r) => r.ip_hash === ipHash(ip))).toHaveLength(0);
  });

  test("H4 honeypot: thank-you shown, nothing saved", async ({ page }) => {
    const ip = await useUniqueIp(page);
    const name = uniqueName("Bot");
    await page.goto(`${BEFORE}/100`);
    await fillRsvp(page, name);
    await page.locator('input[name="company"]').evaluate((el) => ((el as HTMLInputElement).value = "Spam Corp"));
    await submitRsvp(page);
    await expect(page.getByRole("status")).toContainText("Thank you, Bot.");
    const store = readStore(BEFORE_PORT);
    expect(store.rsvps.filter((r) => r.full_name === name)).toHaveLength(0);
    expect(store.form_rate_limits.filter((r) => r.ip_hash === ipHash(ip))).toHaveLength(0);
  });

  test("H4 failing Turnstile: error shown, nothing saved", async ({ page }) => {
    await useUniqueIp(page);
    const name = uniqueName("Blocked");
    await page.goto(`http://localhost:${FAILING_TURNSTILE_PORT}/100`);
    await fillRsvp(page, name);
    await submitRsvp(page);
    await expect(rsvpForm(page).getByRole("alert")).toContainText(MESSAGES.turnstile);
    await expect(page.getByRole("status")).toHaveCount(0);
    expect(readStore(FAILING_TURNSTILE_PORT).rsvps.filter((r) => r.full_name === name)).toHaveLength(0);
  });

  test("H4 sixth RSVP from one IP within 10 minutes is refused", async ({ page }) => {
    test.setTimeout(120_000);
    const ip = await useUniqueIp(page);
    const base = uniqueName("Repeat");
    for (let i = 1; i <= 6; i++) {
      await page.goto(`${BEFORE}/100`);
      await fillRsvp(page, `${base} ${i}`, "2");
      await submitRsvp(page);
      if (i < 6) await expect(page.getByRole("status")).toContainText("Thank you, Repeat.");
    }
    await expect(rsvpForm(page).getByRole("alert")).toContainText(MESSAGES.rateLimited);
    const store = readStore(BEFORE_PORT);
    expect(store.rsvps.filter((r) => r.full_name.startsWith(base))).toHaveLength(5);
    expect(store.form_rate_limits.filter((r) => r.ip_hash === ipHash(ip))).toHaveLength(5);
  });

  test("H4 a form opened before 3:45 PM but sent after it: RSVPs are closed, nothing saved", async ({ page }) => {
    // The DURING server's database clock is 3:50 PM, after the 3:45 PM start; this browser still thinks it is before the start.
    await useUniqueIp(page);
    const name = uniqueName("Late");
    await page.goto(`${DURING}/100`);
    await fillRsvp(page, name);
    await submitRsvp(page);
    await expect(rsvpForm(page).getByRole("alert")).toContainText(CELEBRATION_MESSAGES.rsvpClosed);
    expect(readStore(DURING_PORT).rsvps.filter((r) => r.full_name === name)).toHaveLength(0);
  });
});

test.describe("/100 metadata (H10)", () => {
  const SITE = "http://localhost:3000";

  test("title, description, canonical, celebration share image and Event JSON-LD", async ({ page, request }) => {
    await pinBrowserClock(page, T_BEFORE);
    await page.goto(`${BEFORE}/100`);
    const meta = (sel: string) => page.locator(sel).first().getAttribute("content");
    expect(await page.title()).toContain("100th Milestone Meeting");
    expect((await meta('meta[name="description"]'))?.length ?? 0).toBeGreaterThan(50);
    expect(await page.locator('link[rel="canonical"]').getAttribute("href")).toBe(`${SITE}/100`);
    expect(await meta('meta[property="og:url"]')).toBe(`${SITE}/100`);
    const og = (await meta('meta[property="og:image"]')) ?? "";
    expect(og).toMatch(new RegExp(`^${SITE}/100/opengraph-image`));
    expect(await meta('meta[property="og:image:width"]')).toBe("1200");
    expect(await meta('meta[property="og:image:height"]')).toBe("630");
    expect(await meta('meta[name="twitter:image"]')).toMatch(new RegExp(`^${SITE}/100/`));

    const img = await request.get(`${BEFORE}${new URL(og).pathname}${new URL(og).search}`);
    expect(img.status()).toBe(200);
    expect(img.headers()["content-type"]).toBe("image/png");
    const buf = await img.body();
    expect([buf.readUInt32BE(16), buf.readUInt32BE(20)]).toEqual([1200, 630]);

    const ld = (await page.locator('script[type="application/ld+json"]').allTextContents()).map((s) => JSON.parse(s));
    const event = ld.find((d) => d["@type"] === "Event");
    expect(event).toMatchObject({
      "@context": "https://schema.org",
      name: "100th Milestone Meeting",
      startDate: "2026-12-13T15:45:00+05:30",
      endDate: "2026-12-13T18:00:00+05:30",
      eventStatus: "https://schema.org/EventScheduled",
      eventAttendanceMode: "https://schema.org/OfflineEventAttendanceMode",
      location: { "@type": "Place", address: { "@type": "PostalAddress", postalCode: "600100" } },
      organizer: { "@type": "Organization", name: "Pallikaranai Toastmasters Club" },
    });
  });

  test("sitemap lists /100 and /guestbook", async ({ request }) => {
    const xml = await (await request.get("/sitemap.xml")).text();
    expect(xml).toContain(`<loc>${SITE}/100</loc>`);
    expect(xml).toContain(`<loc>${SITE}/guestbook</loc>`);
  });

  test("home and the main menu link to working /100 and /guestbook pages", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await pinBrowserClock(page, T_BEFORE);
    await page.goto("/");
    await page.getByRole("main").locator('a[href="/100"]').first().click();
    await expect(page).toHaveURL(/\/100$/);
    // Next.js keeps the previous page mounted but hidden, so ask for the visible heading.
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("100th Milestone Meeting");
    const nav = page.getByRole("navigation", { name: "Main" });
    await nav.getByText("More", { exact: true }).click();
    await nav.getByRole("link", { name: "Guestbook", exact: true }).click();
    await expect(page).toHaveURL(/\/guestbook$/);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Guestbook");
  });
});

test.describe("round 1 fix 10: only the approved event name", () => {
  test("/100 before and during, the guestbook and the home page never claim a meeting count", async ({ page }) => {
    await page.clock.setFixedTime(new Date(T_BEFORE));
    await page.goto(`${BEFORE}/100`);
    await expect(page.getByRole("main")).toContainText("Celebrating our 100th Milestone Meeting");
    expect(await unconfirmedCountText(page)).toEqual([]);

    await page.clock.setFixedTime(new Date(T_DURING));
    await page.goto(`${DURING}/100`);
    await expect(page.getByRole("heading", { name: "Happening now" })).toBeVisible();
    expect(await unconfirmedCountText(page)).toEqual([]);

    await page.goto(`${BEFORE}/guestbook`);
    await expect(page.getByRole("main")).toContainText("Wishes for our 100th Milestone Meeting");
    expect(await unconfirmedCountText(page)).toEqual([]);

    await page.goto("/");
    const main = page.getByRole("main");
    await expect(main).toContainText("Chartered");
    await expect(main).toContainText("1 October 2024");
    await expect(main).toContainText("100th Milestone Meeting");
    expect(await unconfirmedCountText(page)).toEqual([]);
  });
});

