import { test } from "@playwright/test";
import { BEFORE_PORT, T_BEFORE } from "./celebration-seed";

const BEFORE = `http://localhost:${BEFORE_PORT}`;
for (const [label, at] of [
  ["T_BEFORE", () => new Date(T_BEFORE)],
  ["real now", () => new Date()],
  ["now minus 6h", () => new Date(Date.now() - 6 * 3600_000)],
  ["now minus 23h", () => new Date(Date.now() - 23 * 3600_000)],
  ["no clock", null],
] as const) {
  test(`probe turnstile with clock ${label}`, async ({ page }) => {
    const logs: string[] = [];
    page.on("console", (m) => logs.push(`${m.type()}: ${m.text()}`.slice(0, 200)));
    page.on("requestfailed", (r) => logs.push(`failed: ${r.url().slice(0, 100)} ${r.failure()?.errorText}`));
    if (at) await page.clock.setFixedTime(at());
    await page.goto(`${BEFORE}/100`);
    let token = "";
    for (let i = 0; i < 20 && !token; i++) {
      await page.waitForTimeout(1000);
      token = await page.locator('input[name="cf-turnstile-response"]').first().inputValue().catch(() => "");
    }
    console.log(`PROBE ${label}: token=${token ? token.slice(0, 20) : "NONE"}\n  ${logs.slice(0, 8).join("\n  ")}`);
  });
}
