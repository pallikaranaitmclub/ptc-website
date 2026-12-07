import { join } from "node:path";
import { expect, test } from "@playwright/test";
import { FAKE_ADMIN } from "../src/lib/admin/fake-users";
import { ADMIN_URL, SEED_PAST_MEETING } from "./admin-seed";
import { signIn } from "./admin-helpers";
import { ALBUM_NUMBER } from "./club-seed";
import { makePng } from "./image-fixtures";

/** Gallery and newsletter screenshots for review, only when PTC_SHOTS_DIR is set (not part of the normal run). */
const dir = process.env.PTC_SHOTS_DIR;
test.skip(!dir, "set PTC_SHOTS_DIR to take gallery screenshots");
test.use({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true });

const shot = (page: import("@playwright/test").Page, name: string, fullPage = true) => page.screenshot({ path: join(dir!, `gal-${name}.png`), fullPage });

test("public gallery and newsletter at 390px", async ({ page }) => {
  await page.goto("/gallery");
  await shot(page, "gallery");
  await page.goto(`/gallery/${ALBUM_NUMBER}`);
  await page.mouse.wheel(0, 2000);
  await page.waitForFunction(() => [...document.querySelectorAll<HTMLImageElement>("[data-testid=photo-thumb] img")].every((i) => i.complete));
  await page.mouse.wheel(0, -2000);
  await shot(page, "album");
  await page.getByTestId("photo-thumb").nth(1).click();
  await expect(page.locator("#photo-2 img")).toHaveJSProperty("complete", true);
  await shot(page, "viewer", false);
  await page.goto("/newsletter");
  await shot(page, "newsletter");
});

test.describe("admin", () => {
  test.use({ baseURL: ADMIN_URL });
  test("admin gallery and newsletters at 390px", async ({ page }) => {
    await signIn(page, FAKE_ADMIN);
    await page.goto(`/admin/gallery?meeting=${SEED_PAST_MEETING.id}`);
    await page.getByTestId("photo-input").setInputFiles([
      { name: "stage-photo.png", mimeType: "image/png", buffer: makePng(3000, 2000, [[0, 65, 101], [242, 223, 116], [119, 36, 50]]) },
      { name: "notes.txt", mimeType: "text/plain", buffer: Buffer.from("not a photo") },
    ]);
    await expect(page.getByRole("status").filter({ hasText: "photo added" })).toBeVisible({ timeout: 20_000 });
    await shot(page, "admin-gallery");
    await page.goto("/admin/newsletters");
    await shot(page, "admin-newsletters");
    await page.goto("/admin/newsletters/new");
    await shot(page, "admin-newsletter-new");
  });
});
