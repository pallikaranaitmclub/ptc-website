import { expect, test, type Page } from "@playwright/test";
import { FAKE_ADMIN } from "../src/lib/admin/fake-users";
import { PERSON_PHOTO_NOTES } from "../src/lib/admin/media-forms";
import { FILE_MESSAGES } from "../src/lib/media/files";
import { ADMIN_URL, SEED_PHOTO_PERSON, SEED_PORTRAIT } from "./admin-seed";
import { expectNotice, hasSidewaysScroll, seriousAxe, signIn } from "./admin-helpers";
import { readStore } from "./forms-helpers";
import { imageSize, makePng } from "./image-fixtures";

/**
 * Person photo upload (spec "PTC person photo upload", AC1 to AC9) in the
 * browser, on the admin server (its own fake store, fake sign-in). One seeded
 * person (every switch off, Sergeant at Arms of 2026-27). Generated pictures
 * only, invented names. In order.
 */
test.use({ baseURL: ADMIN_URL, viewport: { width: 375, height: 812 }, hasTouch: true });
test.describe.configure({ mode: "serial" });

const store = () => readStore(3104);
const person = () => store().people.find((p) => p.id === SEED_PORTRAIT.id)!;
/** This person's files (the other seeded person photo is left out). */
const files = () => store().storage_objects.filter((o) => o.name.startsWith("people/") && o.name !== SEED_PHOTO_PERSON.file);
const card = (page: Page) => page.getByRole("listitem").filter({ hasText: SEED_PORTRAIT.name });

async function openPerson(page: Page) {
  await signIn(page, FAKE_ADMIN);
  await page.goto(`/admin/people/${SEED_PORTRAIT.id}`);
  await expect(page.getByRole("heading", { level: 2, name: "Photo" })).toBeVisible();
}

/**
 * Tap Save changes and wait for the notice the reloaded page shows. A chosen
 * photo is uploaded first through another server action, so waiting for the
 * first server-action answer is not enough: the notice is the signal.
 */
async function save(page: Page, notice: string) {
  await page.getByRole("button", { name: "Save changes" }).click();
  await expectNotice(page, notice, { timeout: 15_000 });
}

test("AC1 + AC2 + AC3 + AC5 a wrong file is explained and not uploaded; a photo is made smaller and stays private without consent", async ({ page }) => {
  await openPerson(page);
  const field = page.getByLabel(/^Add photo/);
  await expect(field).toBeVisible();
  await expect(page.getByRole("checkbox", { name: "Remove photo" })).toHaveCount(0);

  // AC2: not JPG, PNG or WebP, or over 10 MB: a clear message and nothing uploaded
  await field.setInputFiles({ name: "notes.gif", mimeType: "image/gif", buffer: Buffer.from("GIF89a not really") });
  await expect(page.getByText(FILE_MESSAGES.personPhotoType)).toBeVisible();
  await page.getByRole("button", { name: "Save changes" }).click(); // refused in the browser: nothing is uploaded or saved
  await expect(page.getByText(FILE_MESSAGES.personPhotoType)).toBeVisible();
  await field.setInputFiles({ name: "huge.jpg", mimeType: "image/jpeg", buffer: Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(11 * 1024 * 1024, 1)]) });
  await expect(page.getByText(FILE_MESSAGES.personPhotoTooBig)).toBeVisible();
  expect(files()).toHaveLength(0);

  // a real photo: shrunk to 800px on the long side, re-encoded, uploaded to private-media (AC3), kept private (AC5)
  await field.setInputFiles({ name: "portrait.png", mimeType: "image/png", buffer: makePng(1200, 1600, [[0, 65, 101], [242, 223, 116]]) });
  await save(page, `Saved. ${PERSON_PHOTO_NOTES.bothOff}`);
  const [file] = files();
  expect(file.bucket_id).toBe("private-media");
  expect(file.name).toMatch(/^people\/[a-z0-9-]{8,64}\.(webp|jpg)$/);
  expect(imageSize(Buffer.from(file.data, "base64"))).toMatchObject({ width: 600, height: 800 });
  expect(person().photo_path).toBe(`private-media/${file.name}`);
  expect((await page.request.get(`/fake-media/public/public-media/${file.name}`)).status()).toBe(404);
  // the admin preview is a short-lived signed link, never a public one
  expect(await page.getByTestId("person-photo").getAttribute("src")).toMatch(/^\/fake-media\/sign\/private-media\/people\/.+\?token=/);
  await expect(page.getByLabel(/^Replace photo/)).toBeVisible();
  await expect(page.getByRole("checkbox", { name: "Remove photo" })).toBeVisible();
  expect(await (await page.request.get("/excom")).text()).not.toContain(SEED_PORTRAIT.name);
  expect(await seriousAxe(page)).toEqual([]);
  expect(await hasSidewaysScroll(page)).toBe(false);
});

test("AC4 + AC9 both switches on: the photo is public and the ExCom card shows it, cropped a little above the middle", async ({ page }) => {
  await openPerson(page);
  await page.getByRole("checkbox", { name: "Show this person on the website" }).check();
  await page.getByRole("checkbox", { name: "Show their photo" }).check();
  await save(page, "Saved. The website follows these switches now.");
  const [file] = files();
  expect(file.bucket_id).toBe("public-media");
  expect(person().photo_path).toBe(`public-media/${file.name}`);

  const photo = () => card(page).getByRole("img", { name: `Photo of ${SEED_PORTRAIT.name}` });
  await expect(async () => {
    await page.goto("/excom");
    await expect(photo()).toBeVisible({ timeout: 1000 });
  }).toPass({ timeout: 10_000 });
  await expect.poll(() => photo().evaluate((img) => (img as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
  expect(await photo().evaluate((img) => getComputedStyle(img).objectPosition)).toBe("50% 30%");
});

test("AC6 Replace: only the new file is left and it is public", async ({ page }) => {
  await openPerson(page);
  const old = files()[0].name;
  await page.getByLabel(/^Replace photo/).setInputFiles({ name: "second.png", mimeType: "image/png", buffer: makePng(900, 900, [[119, 36, 50]]) });
  await save(page, "Saved");
  const now = files();
  expect(now).toHaveLength(1);
  expect(now[0].name).not.toBe(old);
  expect(now[0].bucket_id).toBe("public-media");
  expect(person().photo_path).toBe(`public-media/${now[0].name}`);
  expect((await page.request.get(`/fake-media/public/public-media/${old}`)).status()).toBe(404);
});

test("AC5 unticking Show their photo moves the file back to private and the ExCom card loses it", async ({ page }) => {
  await openPerson(page);
  await page.getByRole("checkbox", { name: "Show their photo" }).uncheck();
  await save(page, `Saved. ${PERSON_PHOTO_NOTES.photoOff}`);
  const [file] = files();
  expect(file.bucket_id).toBe("private-media");
  expect(person().photo_path).toBe(`private-media/${file.name}`);
  expect((await page.request.get(`/fake-media/public/public-media/${file.name}`)).status()).toBe(404);
  await expect(async () => {
    await page.goto("/excom");
    await expect(card(page)).toBeVisible({ timeout: 1000 });
    await expect(card(page).getByRole("img")).toHaveCount(0, { timeout: 1000 });
  }).toPass({ timeout: 10_000 });
});

test("AC7 Remove: no photo and no file", async ({ page }) => {
  await openPerson(page);
  await page.getByRole("checkbox", { name: "Remove photo" }).check();
  await save(page, "Saved. The website follows these switches now.");
  expect(person().photo_path).toBeNull();
  expect(files()).toHaveLength(0);
  await expect(page.getByLabel(/^Add photo/)).toBeVisible();
});
