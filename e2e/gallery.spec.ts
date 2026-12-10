import { expect, test, type Page } from "@playwright/test";
import { hasSidewaysScroll, seriousAxe } from "./admin-helpers";
import { ALBUM_NUMBER, CHARTER_PHOTOS, GALLERY_PHOTOS, HIDDEN_PHOTO, ISSUES, UNPUBLISHED_PHOTO } from "./club-seed";

/**
 * G1, G2, G3 and GA7 on the main test server (port 3100): seeded generated
 * photos for Meeting #64 and two newsletter issues (e2e/club-seed.ts).
 */

test.use({ viewport: { width: 375, height: 812 }, hasTouch: true });

/** Sum of layout-shift entries from page load until now (CLS without session windows; 0 means nothing moved). */
async function layoutShift(page: Page): Promise<number> {
  return page.evaluate(
    () =>
      new Promise<number>((resolve) => {
        let total = 0;
        new PerformanceObserver((list) => {
          for (const e of list.getEntries() as unknown as { value: number; hadRecentInput: boolean }[]) if (!e.hadRecentInput) total += e.value;
        }).observe({ type: "layout-shift", buffered: true });
        setTimeout(() => resolve(total), 500);
      }),
  );
}

async function allImagesHaveAlt(page: Page): Promise<string[]> {
  return page.locator("main img").evaluateAll((imgs) => imgs.filter((i) => !(i.getAttribute("alt") ?? "").trim()).map((i) => i.outerHTML.slice(0, 80)));
}

test("G1 /gallery lists the album with its cover, date, theme and photo count", async ({ page }) => {
  await page.goto("/gallery");
  await expect(page.locator("h1")).toHaveCount(1);
  await expect(page.locator("h1")).toHaveText("Photo gallery");
  const card = page.getByTestId("album-card").filter({ hasText: `Meeting #${ALBUM_NUMBER}` });
  await expect(card).toHaveAttribute("href", `/gallery/${ALBUM_NUMBER}`);
  await expect(card).toContainText("8 photos");
  await expect(card).toContainText(`Theme: Test theme ${ALBUM_NUMBER}`);
  await expect(card.locator("img")).toHaveAttribute("alt", GALLERY_PHOTOS[0].alt);
  // meetings without public photos have no album
  await expect(page.getByTestId("album-card")).toHaveCount(1);
  expect(await allImagesHaveAlt(page)).toEqual([]);
  expect(await page.title()).toMatch(/Photo gallery \| Pallikaranai Toastmasters Club/);
  expect(await page.locator('link[rel="canonical"]').getAttribute("href")).toMatch(/\/gallery$/);
});

test("Before we chartered: the gallery links to the album of photos with no meeting", async ({ page }) => {
  await page.goto("/gallery");
  const card = page.getByTestId("before-charter-card");
  await expect(card).toHaveAttribute("href", "/gallery/before-we-chartered");
  await expect(card).toContainText(`${CHARTER_PHOTOS.length} photos`);
  await card.click();
  await expect(page).toHaveURL(/\/gallery\/before-we-chartered$/);
  // the gallery page stays in the DOM, hidden, after a client navigation
  await expect(page.locator("h1:visible")).toHaveText("Before we chartered");
  await page.reload();
  await expect(page.locator("h1")).toHaveCount(1);
  await expect(page.getByTestId("photo-thumb")).toHaveCount(CHARTER_PHOTOS.length);
  for (const p of CHARTER_PHOTOS) await expect(page.locator(`main img[alt="${p.alt}"]`).first()).toBeVisible();
  // meeting photos stay in their own albums
  expect(await page.content()).not.toContain(GALLERY_PHOTOS[0].alt);
  expect(await allImagesHaveAlt(page)).toEqual([]);
  expect(await hasSidewaysScroll(page)).toBe(false);
  expect(await seriousAxe(page)).toEqual([]);
  expect(await page.locator('link[rel="canonical"]').getAttribute("href")).toMatch(/\/gallery\/before-we-chartered$/);
});

test("G1 an album shows only consented, published photos with captions and alt text", async ({ page }) => {
  await page.goto(`/gallery/${ALBUM_NUMBER}`);
  await expect(page.locator("h1")).toHaveCount(1);
  await expect(page.locator("h1")).toHaveText(`Meeting #${ALBUM_NUMBER} photos`);
  const thumbs = page.getByTestId("photo-thumb");
  await expect(thumbs).toHaveCount(GALLERY_PHOTOS.length);
  await expect(page.getByRole("main")).toContainText("Test caption 1");
  const html = await page.content();
  for (const hidden of [HIDDEN_PHOTO, UNPUBLISHED_PHOTO]) {
    expect(html).not.toContain(hidden.name);
    expect(html).not.toContain(hidden.alt);
  }
  expect(html).not.toContain("private-media");
  expect(await allImagesHaveAlt(page)).toEqual([]);
  // images are served through next/image with sizes, from the public file only
  const img = thumbs.first().locator("img");
  expect(await img.getAttribute("sizes")).toBeTruthy();
  expect(decodeURIComponent((await img.getAttribute("src")) ?? "")).toContain(`/fake-media/public/public-media/${GALLERY_PHOTOS[0].name}`);
  // below the fold is lazy
  expect(await thumbs.nth(6).locator("img").getAttribute("loading")).toBe("lazy");
});

test("G1 private and unknown files are not served; unknown albums are a real 404", async ({ request }) => {
  expect((await request.get(`/fake-media/public/public-media/${GALLERY_PHOTOS[0].name}`)).status()).toBe(200);
  expect((await request.get(`/fake-media/public/public-media/${HIDDEN_PHOTO.name}`)).status()).toBe(404);
  expect((await request.get(`/fake-media/public/private-media/${HIDDEN_PHOTO.name}`)).status()).toBe(404);
  expect((await request.get(`/fake-media/sign/private-media/${HIDDEN_PHOTO.name}?token=guess`)).status()).toBe(404);
  expect((await request.get("/gallery/999")).status()).toBe(404);
  expect((await request.get("/gallery/abc")).status()).toBe(404);
  expect((await request.get("/gallery/500")).status()).toBe(404); // a draft meeting
});

test("G1 the viewer opens a photo larger, works with the keyboard, and Escape closes it", async ({ page }) => {
  await page.goto(`/gallery/${ALBUM_NUMBER}`);
  await page.getByTestId("photo-thumb").first().click();
  const first = page.locator("#photo-1");
  await expect(first).toBeVisible();
  await expect(first.getByRole("heading")).toHaveText(`Photo 1 of ${GALLERY_PHOTOS.length}`);
  await expect(first.getByRole("link", { name: "Close the photo" })).toBeFocused();
  await expect(first.locator("img")).toHaveAttribute("alt", GALLERY_PHOTOS[0].alt);
  await page.keyboard.press("ArrowRight");
  await expect(page.locator("#photo-2")).toBeVisible();
  await expect(first).toBeHidden();
  // Tab stays inside the open photo
  for (let i = 0; i < 4; i++) await page.keyboard.press("Tab");
  expect(await page.evaluate(() => !!document.activeElement?.closest("#photo-2"))).toBe(true);
  await page.keyboard.press("ArrowLeft");
  await expect(first).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(first).toBeHidden();
  await expect(page.locator("#thumb-1")).toBeFocused();
});

test("G1 the viewer follows a sideways swipe", async ({ page }) => {
  await page.goto(`/gallery/${ALBUM_NUMBER}#photo-3`);
  await expect(page.locator("#photo-3")).toBeVisible();
  // the enhancement has started once it has moved focus into the open photo
  await expect(page.locator("#photo-3").getByRole("link", { name: "Close the photo" })).toBeFocused();
  const swipe = (from: number, to: number) =>
    page.evaluate(
      ([a, b]) => {
        const t = (x: number) => new Touch({ identifier: 1, target: document.body, clientX: x, clientY: 300 });
        document.dispatchEvent(new TouchEvent("touchstart", { touches: [t(a)], changedTouches: [t(a)] }));
        document.dispatchEvent(new TouchEvent("touchend", { touches: [], changedTouches: [t(b)] }));
      },
      [from, to],
    );
  await swipe(300, 100);
  await expect(page.locator("#photo-4")).toBeVisible();
  await swipe(100, 300);
  await expect(page.locator("#photo-3")).toBeVisible();
});

test.describe("without JavaScript", () => {
  test.use({ javaScriptEnabled: false });
  test("G1 the viewer works as plain links", async ({ page }) => {
    await page.goto(`/gallery/${ALBUM_NUMBER}`);
    await page.getByTestId("photo-thumb").nth(1).click();
    await expect(page.locator("#photo-2")).toBeVisible();
    await page.locator("#photo-2").getByRole("link", { name: "Next photo" }).click();
    await expect(page.locator("#photo-3")).toBeVisible();
    await page.locator("#photo-3").getByRole("link", { name: "Close the photo" }).click();
    await expect(page.locator("#photo-3")).toBeHidden();
    await expect(page).toHaveURL(/#thumb-3$/);
  });
});

test("GA7 gallery pages at 375px: axe clean, no sideways scroll, no layout shift on the album", async ({ page }) => {
  for (const path of ["/gallery", `/gallery/${ALBUM_NUMBER}`, "/newsletter"]) {
    await page.goto(path);
    expect(await seriousAxe(page), path).toEqual([]);
    expect(await hasSidewaysScroll(page), path).toBe(false);
  }
  await page.goto(`/gallery/${ALBUM_NUMBER}`);
  const thumbsLoaded = () =>
    page.waitForFunction(() => [...document.querySelectorAll<HTMLImageElement>("[data-testid=photo-thumb] img")].every((i) => i.complete && i.naturalWidth > 0));
  await page.mouse.wheel(0, 3000);
  await thumbsLoaded();
  await page.mouse.wheel(0, -3000);
  expect(await layoutShift(page)).toBe(0);
  // the open viewer is axe clean too
  await page.goto(`/gallery/${ALBUM_NUMBER}#photo-1`);
  await expect(page.locator("#photo-1")).toBeVisible();
  expect(await seriousAxe(page)).toEqual([]);
});

test("G3 a recap with public photos links to its album", async ({ page }) => {
  await page.goto(`/meetings/${ALBUM_NUMBER}`);
  const link = page.getByRole("link", { name: `See all ${GALLERY_PHOTOS.length} photos` });
  await expect(link).toHaveAttribute("href", `/gallery/${ALBUM_NUMBER}`);
  await link.click();
  await expect(page).toHaveURL(new RegExp(`/gallery/${ALBUM_NUMBER}$`));
  await expect(page.getByRole("heading", { level: 1, name: `Meeting #${ALBUM_NUMBER} photos` })).toBeVisible();
});

test("G2 /newsletter lists published issues with a PDF link and its size; drafts stay private", async ({ page, request }) => {
  await page.goto("/newsletter");
  await expect(page.locator("h1")).toHaveCount(1);
  await expect(page.locator("h1")).toHaveText("The Pallikaranai Pulse");
  const issues = page.getByTestId("newsletter-issue");
  await expect(issues).toHaveCount(1);
  await expect(issues.first()).toContainText("Issue 2");
  await expect(issues.first()).toContainText(ISSUES.published.title);
  await expect(issues.first()).toContainText("October 2026");
  await expect(page.getByRole("main")).not.toContainText(ISSUES.draft.title);
  const pdf = issues.first().getByRole("link", { name: /Read the PDF/ });
  await expect(pdf).toContainText(/\(\d+ KB\)/);
  const href = (await pdf.getAttribute("href")) ?? "";
  expect(href).toBe(`/fake-media/public/public-media/${ISSUES.published.pdf}`);
  const res = await request.get(href);
  expect(res.status()).toBe(200);
  expect(res.headers()["content-type"]).toBe("application/pdf");
  expect((await res.body()).subarray(0, 5).toString()).toBe("%PDF-");
  expect((await request.get(`/fake-media/public/public-media/${ISSUES.draft.pdf}`)).status()).toBe(404);
  await expect(issues.first().locator("img")).toHaveAttribute("alt", "Cover of The Pallikaranai Pulse issue 2");
});
