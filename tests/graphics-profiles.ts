import { expect, test } from "@playwright/test";

const PROFILES = ["performance", "balanced", "cinematic"] as const;

// Each profile builds a different post-processing graph (cinematic adds SSR and normal pre-pass),
// so boot a reflective station under every profile and fail on bootstrap or shader-graph errors.
for (const profile of PROFILES) {
  test(`boots the materials station on the ${profile} profile`, async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (err) => errors.push(String(err)));
    page.on("console", (msg) => {
      if (msg.type() === "error") errors.push(msg.text());
    });
    await page.addInitScript((graphicsProfile) => {
      localStorage.setItem("kinema.user-settings.v1", JSON.stringify({ graphicsProfile }));
    }, profile);

    await page.goto("/?station=materials", { waitUntil: "domcontentloaded" });
    await page.waitForFunction(() => Boolean((window as any).__KINEMA__), undefined, { timeout: 60_000 });
    const grounded = await page.evaluate(() => (window as any).__KINEMA__.waitFor("p.isGrounded === true", 60_000));
    expect(grounded).toBe(true);
    // Let a few frames render so lazily compiled post-processing nodes build.
    await page.waitForTimeout(1_500);

    expect(errors.filter((e) => /Fatal bootstrap|THREE\.TSL|TypeError/.test(e))).toEqual([]);
  });
}
