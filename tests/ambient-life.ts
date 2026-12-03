import { expect, test, type Page } from "@playwright/test";

type Census = {
  peepers: number;
  peepersAwake: number;
  birds: number;
  birdsAloft: number;
  monkeys: number;
  blinkToys: number;
  coconuts: number;
};

async function ready(page: Page, url: string): Promise<void> {
  await page.goto(url, { waitUntil: "domcontentloaded" });
  await page.locator("canvas").waitFor({ state: "visible", timeout: 60_000 });
  await page.waitForFunction(() => Boolean((window as any).__KINEMA__), undefined, { timeout: 60_000 });
  expect(await page.evaluate(() => (window as any).__KINEMA__.waitFor("p.isGrounded === true", 60_000))).toBe(true);
}

const census = (page: Page): Promise<Census> => page.evaluate(() => (window as any).__KINEMA__.getAmbientCensus());

test.describe("Ambient life", () => {
  test("the showcase's jack-in-the-boxes wake for a hero nearby and the rest stay shut", async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await ready(page, "/?spawn=entrance");

    await expect.poll(async () => (await census(page)).peepers, { timeout: 15_000 }).toBeGreaterThan(10);
    const settled = await census(page);
    expect(settled.birds).toBeGreaterThan(20);
    expect(settled.blinkToys).toBeGreaterThan(0);
    expect(settled.monkeys).toBe(0);
    // Two boxes stand by the entrance; the others are far down the hall.
    await expect.poll(async () => (await census(page)).peepersAwake, { timeout: 10_000 }).toBeGreaterThan(0);
    expect((await census(page)).peepersAwake).toBeLessThan(5);
    expect(errors).toEqual([]);
  });

  test("on the course a monkey throws coconuts and the birds by the start take off", async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await ready(page, "/?station=adventure");

    await expect.poll(async () => (await census(page)).monkeys, { timeout: 15_000 }).toBe(3);
    // The start tree is a few metres from the spawn point: in range from the first second.
    await expect.poll(async () => (await census(page)).coconuts, { timeout: 15_000 }).toBeGreaterThan(0);
    await expect.poll(async () => (await census(page)).birdsAloft, { timeout: 10_000 }).toBeGreaterThan(0);
    expect(errors).toEqual([]);
  });
});
