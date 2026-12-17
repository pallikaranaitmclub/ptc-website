import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { MESSAGES } from "../src/lib/forms/fields";
import { upcomingSundays } from "../src/lib/forms/visit-dates";
import { T_BEFORE } from "./celebration-seed";
import {
  FAILING_TURNSTILE_PORT,
  ipHash,
  pinBrowserClock,
  readStore,
  TEST_ENV,
  uniqueName,
  useUniqueIp,
  waitForTurnstile,
} from "./forms-helpers";

const ADDRESS = "9-29, 5th Cross Street, Kamakoti Nagar, Pallikaranai, Chennai 600100";

/** The first Sunday the form offers, on the servers' and the browser's fixed clock (T_BEFORE). */
function nextSunday(): { ymd: string; label: string } {
  const ymd = upcomingSundays(new Date(T_BEFORE), "4:00 PM")[0];
  const label = new Intl.DateTimeFormat("en-GB", {
    timeZone: "UTC",
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  })
    .format(new Date(`${ymd}T12:00:00Z`))
    .replace(/^(\w+) /, "$1, ");
  return { ymd, label };
}

async function fillValid(page: Page, name: string) {
  const form = page.getByRole("form", { name: "Guest registration" });
  await form.getByLabel("Full name").fill(name);
  await form.getByLabel(/Mobile number/).fill("+91 90000 00001");
  await form.getByRole("textbox", { name: /^Email/ }).fill("guest@example.com");
  await form.getByLabel(/How did you hear about us/).selectOption("Google");
  await form.getByRole("checkbox", { name: /I agree that the club may contact me/ }).check();
}

async function submit(page: Page) {
  await waitForTurnstile(page);
  await page.getByRole("button", { name: "Register my visit" }).click();
}

test.describe("visit form", () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    // The form lists the coming Sundays from the browser's clock; pin it to the servers' clock.
    await pinBrowserClock(page, T_BEFORE);
  });

  test("F1/F2 happy path saves one row, sends one alert, offers WhatsApp and calendar", async ({ page, request }) => {
    const ip = await useUniqueIp(page);
    const name = uniqueName("Kavya");
    const { ymd, label } = nextSunday();
    await page.goto("/visit");
    await expect(page.getByRole("radio", { name: label })).toBeChecked();
    await fillValid(page, name);
    await submit(page);

    const thanks = page.getByRole("status");
    await expect(thanks).toContainText("Thank you, Kavya.");
    await expect(thanks).toContainText(`We look forward to seeing you on ${label}.`);
    await expect(thanks).toContainText("4:00 PM to 6:00 PM");
    await expect(thanks).toContainText("Little Millennium Preschool, Pallikaranai");

    const store = readStore();
    const rows = store.guest_registrations.filter((r) => r.full_name === name);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ phone: "+91 90000 00001", visit_date: ymd, heard_from: "Google", alert_status: "sent" });
    const limits = store.form_rate_limits.filter((r) => r.ip_hash === ipHash(ip));
    expect(limits).toHaveLength(1);
    expect(limits[0].ip_hash).toMatch(/^[0-9a-f]{64}$/);
    expect(JSON.stringify(store)).not.toContain(ip);
    const mails = store.outbox.filter((m) => m.text.includes(name));
    expect(mails).toHaveLength(1);
    expect(mails[0].to).toBe(TEST_ENV.VPM_ALERT_EMAIL);
    expect(mails[0].text).toContain("+91 90000 00001");

    // F2: WhatsApp with the date
    const wa = thanks.getByRole("link", { name: /Chat with us on WhatsApp/ });
    const waUrl = new URL((await wa.getAttribute("href")) ?? "");
    expect(waUrl.origin + waUrl.pathname).toBe("https://wa.me/919159981834");
    expect(waUrl.searchParams.get("text")).toContain(label);
    expect(await wa.getAttribute("href")).toContain(encodeURIComponent(label));

    // F2: the calendar file
    const cal = thanks.getByRole("link", { name: /Add to calendar/ });
    const res = await request.get((await cal.getAttribute("href")) ?? "");
    expect(res.status()).toBe(200);
    expect(res.headers()["content-type"]).toContain("text/calendar");
    const ics = (await res.text()).replace(/\r\n /g, "");
    expect(ics.startsWith("BEGIN:VCALENDAR")).toBe(true);
    expect(ics).toContain(`DTSTART:${ymd.replace(/-/g, "")}T103000Z`);
    expect(ics).toContain(`DTEND:${ymd.replace(/-/g, "")}T123000Z`);
    const location = /LOCATION:(.*)\r\n/.exec(ics)?.[1].replace(/\\,/g, ",");
    expect(location).toContain(ADDRESS);
  });

  test("round 1 fixes 6, 8, 9: visit copy, and no form heading above the thank-you", async ({ page }) => {
    await useUniqueIp(page);
    await page.goto("/visit");
    const main = page.getByRole("main");
    await expect(main).toContainText("Pallikaranai Toastmasters Club is a public speaking club in Chennai. Guests are welcome every Sunday.");
    await expect(main).toContainText("You can just watch and see how a meeting works.");
    await expect(main).toContainText("Your first two visits are free.");
    await expect(main).not.toContainText("You may be invited to say a few words");
    await expect(main).not.toContainText("It only takes a minute");
    await expect(main).toContainText("Questions first? Message TM Guru R on WhatsApp.");
    await expect(page.getByRole("heading", { name: "Tell us you are coming" })).toBeVisible();
    await expect(page.locator('[data-action="visit"]')).toHaveCount(1); // round 1, fix 4
    await fillValid(page, uniqueName("Selvi"));
    await submit(page);
    const thanks = page.getByRole("status");
    await expect(thanks).toContainText("Thank you, Selvi.");
    await expect(thanks).toBeFocused();
    await expect(page.getByRole("heading", { name: "Tell us you are coming" })).toHaveCount(0);
    await expect(main).not.toContainText("Questions first?");
  });

  test("F3 Tamil text and emoji in the name are accepted", async ({ page }) => {
    await useUniqueIp(page);
    const name = `கவியா 🎤 ${uniqueName("x")}`;
    await page.goto("/visit");
    await fillValid(page, name);
    await submit(page);
    await expect(page.getByRole("status")).toContainText("Thank you, கவியா.");
    expect(readStore().guest_registrations.filter((r) => r.full_name === name)).toHaveLength(1);
  });

  test("F3/F9 validation errors are linked to their inputs, nothing is saved, no serious axe issues", async ({ page }) => {
    const ip = await useUniqueIp(page);
    await page.goto("/visit");
    const form = page.getByRole("form", { name: "Guest registration" });
    await form.getByLabel("Full name").fill("a".repeat(101));
    await form.getByLabel(/Mobile number/).fill("12345");
    await form.getByRole("textbox", { name: /^Email/ }).fill("not-an-email");
    await page.getByRole("button", { name: "Register my visit" }).click();

    const expectError = async (label: RegExp | string, message: string) => {
      const input = form.getByLabel(label);
      await expect(input).toHaveAttribute("aria-invalid", "true");
      const ids = ((await input.getAttribute("aria-describedby")) ?? "").split(" ");
      const texts = await Promise.all(ids.map((id) => page.locator(`[id="${id}"]`).innerText()));
      expect(texts.join(" ")).toContain(message);
    };
    await expectError("Full name", MESSAGES.nameTooLong);
    await expectError(/Mobile number/, MESSAGES.phoneInvalid);
    await expectError("Email (optional)", MESSAGES.emailInvalid);
    await expectError(/I agree that the club may contact me/, MESSAGES.guestConsent);
    await expect(form.getByLabel("Full name")).toBeFocused();

    await form.getByLabel("Full name").fill("");
    await page.getByRole("button", { name: "Register my visit" }).click();
    await expectError("Full name", MESSAGES.nameRequired);

    const results = await new AxeBuilder({ page }).analyze();
    const bad = results.violations.filter((v) => v.impact === "serious" || v.impact === "critical");
    expect(bad.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`)).toEqual([]);

    const store = readStore();
    expect(store.form_rate_limits.filter((r) => r.ip_hash === ipHash(ip))).toHaveLength(0);
  });

  test("F4 honeypot: thank-you shown, nothing saved or sent", async ({ page }) => {
    const ip = await useUniqueIp(page);
    const name = uniqueName("Bot");
    await page.goto("/visit");
    await fillValid(page, name);
    await page.locator('input[name="company"]').evaluate((el) => ((el as HTMLInputElement).value = "Spam Corp"));
    await submit(page);
    await expect(page.getByRole("status")).toContainText("Thank you, Bot.");
    const store = readStore();
    expect(store.guest_registrations.filter((r) => r.full_name === name)).toHaveLength(0);
    expect(store.outbox.filter((m) => m.text.includes(name))).toHaveLength(0);
    expect(store.form_rate_limits.filter((r) => r.ip_hash === ipHash(ip))).toHaveLength(0);
  });

  test("F4 failing Turnstile secret: error shown, nothing saved", async ({ page }) => {
    await useUniqueIp(page);
    const name = uniqueName("Blocked");
    await page.goto(`http://localhost:${FAILING_TURNSTILE_PORT}/visit`);
    await fillValid(page, name);
    await submit(page);
    await expect(page.getByRole("form", { name: "Guest registration" }).getByRole("alert")).toContainText(MESSAGES.turnstile);
    await expect(page.getByRole("status")).toHaveCount(0);
    const store = readStore(FAILING_TURNSTILE_PORT);
    expect(store.guest_registrations.filter((r) => r.full_name === name)).toHaveLength(0);
  });

  test("F4 sixth registration from one IP within 10 minutes is refused", async ({ page }) => {
    test.setTimeout(120_000);
    const ip = await useUniqueIp(page);
    const base = uniqueName("Repeat");
    for (let i = 1; i <= 6; i++) {
      await page.goto("/visit");
      await fillValid(page, `${base} ${i}`);
      await submit(page);
      if (i < 6) await expect(page.getByRole("status")).toContainText("Thank you, Repeat.");
    }
    await expect(page.getByRole("form", { name: "Guest registration" }).getByRole("alert")).toContainText(MESSAGES.rateLimited);
    const store = readStore();
    expect(store.guest_registrations.filter((r) => r.full_name.startsWith(base))).toHaveLength(5);
    expect(store.form_rate_limits.filter((r) => r.ip_hash === ipHash(ip))).toHaveLength(5);
  });

  test("F9 keyboard only: fill and submit with Tab, Space and Enter", async ({ page }) => {
    await useUniqueIp(page);
    const name = uniqueName("Keys");
    await page.goto("/visit");
    await page.getByLabel("Full name").focus();
    await page.keyboard.type(name);
    await page.keyboard.press("Tab");
    await page.keyboard.type("90000 00001");
    for (let i = 0; i < 12; i++) {
      await page.keyboard.press("Tab");
      const focused = await page.evaluate(() => {
        const el = document.activeElement as HTMLInputElement | null;
        return { name: el?.getAttribute("name"), type: el?.getAttribute("type"), tag: el?.tagName };
      });
      if (focused.name === "consent") await page.keyboard.press("Space");
      if (focused.tag === "BUTTON" && focused.type === "submit") break;
    }
    await waitForTurnstile(page);
    await expect(page.getByRole("button", { name: "Register my visit" })).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("status")).toContainText("Thank you, Keys.");
    await expect(page.getByRole("status")).toBeFocused();
  });

  test("F9 /visit has one H1 and no serious axe violations at 375px", async ({ page }) => {
    await page.goto("/visit");
    await expect(page.locator("h1")).toHaveCount(1);
    await expect(page.locator("h1")).toHaveText("Visit as a guest");
    const results = await new AxeBuilder({ page }).analyze();
    const bad = results.violations.filter((v) => v.impact === "serious" || v.impact === "critical");
    expect(bad.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`)).toEqual([]);
  });
});
