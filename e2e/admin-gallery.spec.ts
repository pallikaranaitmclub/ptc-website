import { expect, test, type Page } from "@playwright/test";
import { FAKE_ADMIN } from "../src/lib/admin/fake-users";
import { FILE_MESSAGES } from "../src/lib/media/files";
import { ADMIN_URL, SEED_PAST_MEETING } from "./admin-seed";
import { hasSidewaysScroll, seriousAxe, signIn, submit } from "./admin-helpers";
import { readStore } from "./forms-helpers";
import { FAKE_GPS_MARKER, imageSize, makePdf, makePng } from "./image-fixtures";

/**
 * U1, U2, GA1 to GA5 in the browser, on the admin server (its own fake store,
 * fake sign-in). Generated pictures and a tiny generated PDF only. In order.
 */
test.use({ baseURL: ADMIN_URL, viewport: { width: 375, height: 812 }, hasTouch: true });
test.describe.configure({ mode: "serial" });

const store = () => readStore(3104);
const N = SEED_PAST_MEETING.number;
const objectsOf = (prefix: string) => store().storage_objects.filter((o) => o.name.startsWith(prefix));

async function publicText(page: Page, path: string): Promise<string> {
  return (await (await page.request.get(path)).text()).replace(/\s+/g, " ");
}

const ALT = "Test generated picture of coloured bands";

test("GA4 + GA1 photos are made smaller in the browser, refused when not photos or too big, and stay private", async ({ page }) => {
  await signIn(page, FAKE_ADMIN);
  await page.goto(`/admin/gallery?meeting=${SEED_PAST_MEETING.id}`);
  await expect(page.locator("h1")).toHaveText("Photo gallery");
  const big = makePng(3000, 2000, [[0, 65, 101], [242, 223, 116], [119, 36, 50]], { exif: true });
  expect(big.includes(Buffer.from(FAKE_GPS_MARKER))).toBe(true);
  await page.getByTestId("photo-input").setInputFiles([
    { name: "big-photo.png", mimeType: "image/png", buffer: big },
    { name: "notes.txt", mimeType: "text/plain", buffer: Buffer.from("not a photo") },
    { name: "huge.jpg", mimeType: "image/jpeg", buffer: Buffer.alloc(16 * 1024 * 1024, 1) },
  ]);
  await expect(page.getByRole("status").filter({ hasText: "1 photo added" })).toBeVisible({ timeout: 20_000 });
  const rows = page.getByTestId("upload-row");
  await expect(rows.filter({ hasText: "big-photo.png" })).toContainText("2000 x 1333");
  await expect(rows.filter({ hasText: "notes.txt" })).toContainText(FILE_MESSAGES.notImage);
  await expect(rows.filter({ hasText: "huge.jpg" })).toContainText(FILE_MESSAGES.photoTooBig);

  // GA4: stored at most 2000px, re-encoded (WebP), no EXIF/GPS marker left
  const files = objectsOf(`photos/${N}/`);
  expect(files).toHaveLength(1);
  const stored = Buffer.from(files[0].data, "base64");
  const size = imageSize(stored);
  expect(size).toMatchObject({ width: 2000, height: 1333 });
  expect(["image/webp", "image/jpeg"]).toContain(size!.type);
  expect(stored.includes(Buffer.from(FAKE_GPS_MARKER))).toBe(false);
  expect(stored.length).toBeLessThan(big.length);

  // GA1: only in private-media, no public URL, not on the website
  expect(files[0].bucket_id).toBe("private-media");
  expect((await page.request.get(`/fake-media/public/public-media/${files[0].name}`)).status()).toBe(404);
  expect(store().photos.find((p) => p.storage_path.endsWith(files[0].name))).toMatchObject({ consent_confirmed: false, published: false });
  await expect(page.getByTestId("photo-status")).toHaveText("Private: only admins can see it");
  // the admin preview is a short-lived signed link, not a public one
  expect(await page.getByTestId("photo-card").locator("img").getAttribute("src")).toMatch(/^\/fake-media\/sign\/private-media\/.+\?token=/);
  expect(await publicText(page, `/gallery/${N}`)).toContain("No photos from this meeting are on the website yet");
  expect(await publicText(page, "/gallery")).not.toContain(`href="/gallery/${N}"`);
});

test("GA2 consent, a description and Publish put it on /gallery; unticking consent takes it off and back to private", async ({ page }) => {
  await signIn(page, FAKE_ADMIN);
  await page.goto(`/admin/gallery?meeting=${SEED_PAST_MEETING.id}`);
  let card = page.getByTestId("photo-card");
  // publishing needs a description
  await card.getByRole("checkbox", { name: /Everyone clearly shown in this photo agreed to be on the website, and no children are shown/ }).check();
  await card.getByRole("checkbox", { name: "Publish" }).check();
  await submit(page, card.getByRole("button", { name: "Save photo" }));
  await expect(card.getByText("Describe the photo for people who cannot see it before you publish it.")).toBeVisible();

  await card.getByLabel("Describe the photo").fill(ALT);
  await card.getByLabel("Caption").fill("Test caption from the admin");
  await submit(page, card.getByRole("button", { name: "Save photo" }));
  await expect(page.getByTestId("photo-status")).toHaveText("On the website");
  const name = objectsOf(`photos/${N}/`)[0].name;
  expect(objectsOf(`photos/${N}/`)[0].bucket_id).toBe("public-media");

  await expect.poll(() => publicText(page, `/gallery/${N}`)).toContain(ALT);
  expect(await publicText(page, `/gallery/${N}`)).toContain("Test caption from the admin");
  await expect.poll(() => publicText(page, "/gallery")).toContain(`href="/gallery/${N}"`);
  await expect.poll(() => publicText(page, `/meetings/${N}`)).toContain(`/gallery/${N}`);
  const publicUrl = `/fake-media/public/public-media/${name}`;
  expect((await page.request.get(publicUrl)).status()).toBe(200);

  // untick consent: the file goes back first, the old public address stops working, the page drops it
  card = page.getByTestId("photo-card");
  await card.getByRole("checkbox", { name: /Everyone clearly shown/ }).uncheck();
  await submit(page, card.getByRole("button", { name: "Save photo" }));
  await expect(page.getByTestId("photo-status")).toHaveText("Private: only admins can see it");
  expect(objectsOf(`photos/${N}/`)[0].bucket_id).toBe("private-media");
  expect((await page.request.get(publicUrl)).status()).toBe(404);
  await expect.poll(() => publicText(page, `/gallery/${N}`)).not.toContain(ALT);
  expect(store().photos.find((p) => p.storage_path.endsWith(name))).toMatchObject({ consent_confirmed: false, storage_path: `private-media/${name}` });
});

test("GA3 delete removes the file, then the row", async ({ page }) => {
  await signIn(page, FAKE_ADMIN);
  await page.goto(`/admin/gallery?meeting=${SEED_PAST_MEETING.id}`);
  await page.getByText("Delete this photo", { exact: true }).click();
  await submit(page, page.getByRole("button", { name: "Yes, delete this photo" }));
  await expect(page.getByTestId("photo-card")).toHaveCount(0);
  expect(objectsOf(`photos/${N}/`)).toEqual([]);
  expect(store().photos.filter((p) => p.storage_path.includes(`photos/${N}/`))).toEqual([]);
});

test("GA5 newsletters: a non-PDF is refused; a draft's PDF is private; publishing lists it on /newsletter", async ({ page }) => {
  await signIn(page, FAKE_ADMIN);
  await page.goto("/admin/newsletters/new");
  const form = page.getByRole("form", { name: "Add an issue" });
  await form.getByLabel("Issue number").fill("9");
  await form.getByLabel("Title").fill("Test Pulse admin issue");
  await form.getByLabel("Month and year").fill("2026-11");
  await form.getByLabel("Newsletter PDF").setInputFiles({ name: "fake.pdf", mimeType: "application/pdf", buffer: Buffer.from("<html>not a pdf</html>") });
  await form.getByRole("button", { name: "Add this issue" }).click();
  await expect(form.getByText(FILE_MESSAGES.notPdf)).toBeVisible();
  expect(store().newsletters.filter((n) => n.issue_number === 9)).toEqual([]);

  await form.getByLabel("Newsletter PDF").setInputFiles({ name: "pulse-9.pdf", mimeType: "application/pdf", buffer: makePdf("Test issue 9") });
  await form.getByLabel(/Cover picture/).setInputFiles({ name: "cover.png", mimeType: "image/png", buffer: makePng(900, 1200) });
  await form.getByRole("button", { name: "Add this issue" }).click();
  await page.waitForURL(/\/admin\/newsletters\/[0-9a-f-]+\?saved=1$/, { timeout: 20_000 });
  let issue = store().newsletters.find((n) => n.issue_number === 9)!;
  expect(issue).toMatchObject({ published: false, title: "Test Pulse admin issue", published_on: "2026-11-01" });
  expect(issue.pdf_path).toMatch(/^private-media\/newsletters\/9\/.+\.pdf$/);
  expect(issue.cover_path).toMatch(/^private-media\/newsletters\/9\/.+-cover\.(webp|jpg)$/);
  expect(await publicText(page, "/newsletter")).not.toContain("Test Pulse admin issue");
  const pdfName = issue.pdf_path!.slice("private-media/".length);
  expect((await page.request.get(`/fake-media/public/public-media/${pdfName}`)).status()).toBe(404);

  // publish
  const edit = page.getByRole("form", { name: "Edit issue" });
  await edit.getByRole("checkbox", { name: "Published" }).check();
  await submit(page, edit.getByRole("button", { name: "Save changes" }));
  await expect.poll(() => store().newsletters.find((n) => n.issue_number === 9)?.published).toBe(true);
  issue = store().newsletters.find((n) => n.issue_number === 9)!;
  expect(issue).toMatchObject({ published: true, pdf_path: `public-media/${pdfName}` });
  await expect.poll(() => publicText(page, "/newsletter")).toContain("Test Pulse admin issue");
  const res = await page.request.get(`/fake-media/public/public-media/${pdfName}`);
  expect(res.status()).toBe(200);
  expect((await res.body()).subarray(0, 5).toString()).toBe("%PDF-");

  // unpublish moves it back
  await page.getByRole("form", { name: "Edit issue" }).getByRole("checkbox", { name: "Published" }).uncheck();
  await page.getByRole("form", { name: "Edit issue" }).getByRole("button", { name: "Save changes" }).click();
  await expect.poll(() => store().newsletters.find((n) => n.issue_number === 9)?.published).toBe(false);
  expect((await page.request.get(`/fake-media/public/public-media/${pdfName}`)).status()).toBe(404);
  await expect.poll(() => publicText(page, "/newsletter")).not.toContain("Test Pulse admin issue");

  // delete with confirmation
  await page.getByText("Delete this issue", { exact: true }).click();
  await page.getByRole("button", { name: "Yes, delete this issue" }).click();
  await page.waitForURL(/\/admin\/newsletters\?deleted=1$/);
  expect(store().newsletters.filter((n) => n.issue_number === 9)).toEqual([]);
  expect(store().storage_objects.filter((o) => o.name.startsWith("newsletters/9/"))).toEqual([]);
});

test("U1 U2 the gallery and newsletter screens at 375px: axe clean, no sideways scroll, one H1", async ({ page }) => {
  await signIn(page, FAKE_ADMIN);
  for (const path of ["/admin/gallery", `/admin/gallery?meeting=${SEED_PAST_MEETING.id}`, "/admin/newsletters", "/admin/newsletters/new"]) {
    await page.goto(path);
    await expect(page.locator("h1")).toHaveCount(1);
    expect(await seriousAxe(page), path).toEqual([]);
    expect(await hasSidewaysScroll(page), path).toBe(false);
  }
});
