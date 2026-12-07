import { join } from "node:path";
import { test } from "@playwright/test";
import { FAKE_ADMIN } from "../src/lib/admin/fake-users";
import { ADMIN_URL, SEED_PAST_MEETING } from "./admin-seed";
import { signIn } from "./admin-helpers";
import { RECAP_NUMBER } from "./club-seed";

/** Wave 2 screenshots for review, only when PTC_W2_SHOTS_DIR is set (not part of the normal run). */
const dir = process.env.PTC_W2_SHOTS_DIR;
test.skip(!dir, "set PTC_W2_SHOTS_DIR to take the Wave 2 screenshots");
test.use({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true });

async function settle(page: import("@playwright/test").Page) {
  // scroll to the end and back so lazy content is in place before the full-page shot
  await page.evaluate(async () => {
    window.scrollTo(0, document.body.scrollHeight);
    await new Promise((r) => setTimeout(r, 300));
    window.scrollTo(0, 0);
  });
}

test("public club pages at 390px", async ({ page }) => {
  for (const [name, path] of [
    ["meetings", "/meetings"],
    ["recap", `/meetings/${RECAP_NUMBER}`],
    ["journey", "/journey"],
    ["new-to-toastmasters", "/new-to-toastmasters"],
    ["wall-of-fame", "/wall-of-fame"],
    ["excom", "/excom"],
    ["testimonials", "/testimonials"],
  ] as const) {
    await page.goto(path);
    if (name === "new-to-toastmasters") await page.getByRole("main").locator("summary").first().click();
    await settle(page);
    await page.screenshot({ path: join(dir!, `w2-${name}.png`), fullPage: true });
  }
  await page.goto("/");
  await page.getByRole("button", { name: /menu/i }).click();
  await page.getByRole("navigation", { name: "Main" }).getByText("More", { exact: true }).click();
  await page.screenshot({ path: join(dir!, "w2-menu.png") });
});

test.describe("admin", () => {
  test.use({ baseURL: ADMIN_URL });
  test("new admin screens at 390px", async ({ page }) => {
    await signIn(page, FAKE_ADMIN);
    for (const [name, path] of [
      ["admin-meeting-awards", `/admin/meetings/${SEED_PAST_MEETING.id}#awards`],
      ["admin-faqs", "/admin/faqs"],
      ["admin-testimonial-new", "/admin/testimonials/new"],
      ["admin-excom-new", "/admin/excom/new"],
    ] as const) {
      await page.goto(path);
      await settle(page);
      await page.screenshot({ path: join(dir!, `w2-${name}.png`), fullPage: true });
    }
  });
});
