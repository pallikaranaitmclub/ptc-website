import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

const MISSION =
  "We provide a supportive and positive learning experience in which members are empowered to develop communication and leadership skills, resulting in greater self-confidence and personal growth.";
const WHATSAPP_MESSAGE = "Hi, I would like to visit Pallikaranai Toastmasters Club as a guest.";
const ADDRESS = "9-29, 5th Cross Street, Kamakoti Nagar, Pallikaranai, Chennai 600100";

for (const path of ["/"]) {
  test.describe(`home ${path}`, () => {
    // AC4: the facts a guest needs.
    test("shows meeting, venue, mission and links", async ({ page }) => {
      await page.goto(path);
      const main = page.getByRole("main");
      const text = (await main.innerText()).replace(/\s+/g, " ");
      for (const expected of [
        "Sunday",
        "4:00 PM to 6:00 PM",
        "Little Millennium Preschool, Pallikaranai",
        "9-29, 5th Cross Street, Kamakoti Nagar",
        "Please arrive by 3:45 PM",
        "Meeting #104",
        MISSION,
        "Where Leaders Are Made",
        "TM Guru R",
        "+91 91599 81834",
      ]) {
        expect(text).toContain(expected);
      }
      expect(text).toMatch(/6 Dec(ember)? 2026/);
      expect(text).not.toMatch(/IIT Colony|My Little University/);
      await expect(page.locator('a[href="https://www.toastmasters.org"]').first()).toBeAttached();
      await expect(page.locator('a[href="https://district229.org/"]').first()).toBeAttached();
      await expect(page.locator('a[href="tel:+919159981834"]').first()).toBeAttached();
      await expect(main.locator('a[href="/100"]').first()).toBeAttached();
      await expect(main.locator('a[href="/journey"]').first()).toBeAttached();
    });

    // The card shows the meeting's own times; "Arrive by" only when it is earlier
    // than that start (a 3:45 PM meeting has none: src/components/home/load.test.ts).
    test("the Next meeting card shows Meeting #104, 4:00 PM to 6:00 PM, arrive by 3:45 PM", async ({ page }) => {
      await page.goto(path);
      const card = page.getByRole("region", { name: "Next meeting" });
      const text = (await card.innerText()).replace(/\s+/g, " ");
      expect(text).toContain("Meeting #104");
      expect(text).toContain("4:00 PM to 6:00 PM");
      expect(text).toMatch(/Arrive by 3:45 PM/);
    });

    // AC5: calls to action and the map.
    test("CTAs point to /visit and WhatsApp, map loads only on request", async ({ page }) => {
      await page.goto(path);
      const visit = page.getByRole("main").getByRole("link", { name: "Visit as a guest" });
      expect(await visit.count()).toBeGreaterThan(0);
      for (const href of await visit.evaluateAll((els) => els.map((e) => e.getAttribute("href")))) {
        expect(href).toBe("/visit");
      }

      const whatsapp = page.getByRole("main").getByRole("link", { name: /WhatsApp/ }).first();
      const url = new URL((await whatsapp.getAttribute("href")) ?? "");
      expect(url.origin + url.pathname).toBe("https://wa.me/919159981834");
      expect(url.searchParams.get("text")).toBe(WHATSAPP_MESSAGE);
      expect(await whatsapp.getAttribute("href")).toContain(encodeURIComponent(WHATSAPP_MESSAGE));

      const directions = page.getByRole("link", { name: /Get directions/ });
      expect(await directions.getAttribute("href")).toBe(
        `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(ADDRESS)}`,
      );

      await expect(page.locator("iframe")).toHaveCount(0);
      // Do not load Google during tests.
      await page.route("https://www.google.com/**", (route) => route.fulfill({ body: "" }));
      await page.getByRole("button", { name: "Show map" }).click();
      const iframe = page.locator("iframe");
      await expect(iframe).toHaveCount(1);
      await expect(iframe).toHaveAttribute(
        "src",
        `https://www.google.com/maps?q=${encodeURIComponent(ADDRESS)}&output=embed`,
      );
      await expect(iframe).toHaveAttribute("title", /map/i);
    });

    // AC6: one H1 and no serious accessibility problems on a phone.
    test("has exactly one H1 and no serious or critical axe violations at 375px", async ({ page }) => {
      await page.setViewportSize({ width: 375, height: 812 });
      await page.goto(path);
      const h1 = page.locator("h1");
      await expect(h1).toHaveCount(1);
      await expect(h1).toContainText("Pallikaranai Toastmasters Club");
      const results = await new AxeBuilder({ page }).analyze();
      const bad = results.violations.filter((v) => v.impact === "serious" || v.impact === "critical");
      expect(bad.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`)).toEqual([]);
    });
  });
}
