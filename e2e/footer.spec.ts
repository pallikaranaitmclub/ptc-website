import { expect, test } from "@playwright/test";
import { FOOTER_STATEMENT_1, FOOTER_STATEMENT_2 } from "../src/content/brand";

// AC1: both Toastmasters statements, word for word, in the footer of every page.
for (const path of ["/", "/a-page-that-does-not-exist"]) {
  test(`footer on ${path} shows both statements exactly`, async ({ page }) => {
    await page.goto(path);
    const footer = page.getByRole("contentinfo");
    const text = (await footer.innerText()).replace(/\s+/g, " ");
    expect(text).toContain(FOOTER_STATEMENT_1);
    expect(text).toContain(FOOTER_STATEMENT_2);
  });
}

test("unknown pages return a friendly 404", async ({ page }) => {
  const response = await page.goto("/a-page-that-does-not-exist");
  expect(response?.status()).toBe(404);
  await expect(page.getByRole("heading", { level: 1 })).toContainText(/can.t find that page/i);
  await expect(page.getByRole("link", { name: "Visit as a guest" }).first()).toHaveAttribute("href", "/visit");
});

// Member login spec A7: the footer links to the member login on every page.
for (const path of ["/", "/visit", "/wall-of-fame", "/a-page-that-does-not-exist", "/members/login", "/admin/login"]) {
  test(`footer on ${path} links to Member login`, async ({ page }) => {
    await page.goto(path);
    const link = page.getByRole("contentinfo").getByRole("link", { name: "Member login" });
    await expect(link).toHaveCount(1);
    await expect(link).toHaveAttribute("href", "/members/login");
  });
}
