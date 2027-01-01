import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import { FAKE_ADMIN } from "../src/lib/admin/fake-users";
import { ADMIN_URL, SEED_PAST_MEETING } from "./admin-seed";
import { hasSidewaysScroll, seriousAxe, signIn, submit } from "./admin-helpers";
import { readStore } from "./forms-helpers";

/** The meeting flyer: made from the meeting, downloaded, shared and emailed. */
test.use({ baseURL: ADMIN_URL, viewport: { width: 375, height: 812 } });

test("an admin opens the flyer, downloads it, shares it and emails it", async ({ page }) => {
  // A phone that can share files: what was shared is kept for the check below.
  await page.addInitScript(() => {
    const w = window as unknown as { shared: { name: string; text: string }[] };
    w.shared = [];
    Object.defineProperty(navigator, "canShare", { value: () => true });
    Object.defineProperty(navigator, "share", { value: async (d: ShareData) => void w.shared.push({ name: d.files![0].name, text: d.text! }) });
  });
  await signIn(page, FAKE_ADMIN);
  await page.goto("/admin/meetings");
  await page.getByRole("link", { name: /^Flyer/ }).first().click();
  await expect(page.getByTestId("flyer-picture")).toBeVisible();
  const caption = await page.getByTestId("flyer-caption").innerText();
  expect(caption).toContain("Guest visits are free.");
  const fileName = `meeting-${/Meeting #(\d+)/.exec(caption)![1]}-flyer.png`;

  const [file] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Download flyer" }).click()]);
  expect(file.suggestedFilename()).toBe(fileName);
  expect(readFileSync(await file.path()).subarray(1, 4).toString()).toBe("PNG");

  await page.getByRole("button", { name: "Share on WhatsApp" }).click();
  await expect.poll(() => page.evaluate(() => (window as unknown as { shared: unknown[] }).shared)).toEqual([{ name: fileName, text: expect.stringContaining("Guest visits are free.") }]);

  await page.getByLabel("Send the flyer to").fill("flyer.alerts@example.com");
  await submit(page, page.getByRole("button", { name: "Save email address" }));
  await expect(page.getByTestId("flyer-email")).toContainText("On, to flyer.alerts@example.com.");
  await submit(page, page.getByRole("button", { name: "Email me this flyer now" }));
  await expect.poll(() => readStore(3104).outbox.filter((m) => m.to === "flyer.alerts@example.com").map((m) => m.attachments?.[0].filename)).toEqual([fileName]);

  expect(await hasSidewaysScroll(page)).toBe(false);
  expect(await seriousAxe(page)).toEqual([]);
  await page.screenshot({ path: "test-results/flyer-admin.png", fullPage: true });
});

test("the picture is for admins only", async ({ request }) => {
  const res = await request.get("/admin/meetings/00000000-0000-4000-8000-000000000104/flyer/image", { maxRedirects: 0 });
  expect(res.status()).toBe(307);
});

test("the winners flyer waits for the end of the meeting, and its picture is for admins only", async ({ page, request }) => {
  const upcoming = "/admin/meetings/00000000-0000-4000-8000-000000000104/winners";
  const res = await request.get(`/admin/meetings/${SEED_PAST_MEETING.id}/winners/image`, { maxRedirects: 0 });
  expect(res.status()).toBe(307);
  await signIn(page, FAKE_ADMIN);
  await page.goto(upcoming);
  await expect(page.getByText("The winners flyer is ready once the meeting is over.")).toBeVisible();
  await expect(page.getByTestId("flyer-picture")).toHaveCount(0);
});
