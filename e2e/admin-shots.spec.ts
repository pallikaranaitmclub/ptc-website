import { join } from "node:path";
import { test } from "@playwright/test";
import { FAKE_ADMIN } from "../src/lib/admin/fake-users";
import { ADMIN_URL } from "./admin-seed";
import { signIn } from "./admin-helpers";

/** Screenshots for review, only when PTC_SHOTS_DIR is set (not part of the normal run). */
const dir = process.env.PTC_SHOTS_DIR;
test.skip(!dir, "set PTC_SHOTS_DIR to take admin screenshots");
test.use({ baseURL: ADMIN_URL, viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true });

test("admin screenshots at 390px", async ({ page }) => {
  const shot = (name: string) => page.screenshot({ path: join(dir!, `admin-${name}.png`), fullPage: true });
  await page.goto("/admin/login");
  await shot("login");
  await signIn(page, FAKE_ADMIN);
  await shot("dashboard");
  await page.goto("/admin/guestbook");
  await shot("guestbook");
  await page.goto("/admin/meetings/00000000-0000-4000-8000-000000000100");
  await shot("meeting-edit");
  await page.goto("/admin/people/ad5eed00-0000-4000-8000-000000000040");
  await shot("people-consent");
  await page.goto("/admin/settings");
  await shot("settings");
});
