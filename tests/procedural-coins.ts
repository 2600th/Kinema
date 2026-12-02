import { expect, test, type Page } from "@playwright/test";

type CoinDebugEntry = {
  id: string;
  station: string;
  value: number;
  position: { x: number; y: number; z: number };
};

async function waitForRuntimeReady(page: Page, url: string): Promise<void> {
  await page.goto(url, { waitUntil: "domcontentloaded" });
  await page.locator("canvas").waitFor({ state: "visible", timeout: 60_000 });
  await page.waitForFunction(() => Boolean((window as any).__KINEMA__), undefined, { timeout: 60_000 });
  const grounded = await page.evaluate(() => (window as any).__KINEMA__.waitFor("p.isGrounded === true", 60_000));
  expect(grounded).toBe(true);
}

async function getCoinCount(page: Page): Promise<number> {
  return page.evaluate(() => (window as any).__KINEMA__.getCollectibleCount());
}

async function listCoins(page: Page): Promise<CoinDebugEntry[]> {
  return page.evaluate(() => (window as any).__KINEMA__.listCollectibles());
}

async function collectCoin(page: Page, id?: string): Promise<void> {
  const teleported = await page.evaluate((coinId) => (window as any).__KINEMA__.teleportToCollectible(coinId), id);
  expect(teleported).toBe(true);
}

test.describe("Procedural Coins", () => {
  test("collecting coins increments the runtime collectible count and removes them from the debug list", async ({ page }) => {
    await waitForRuntimeReady(page, "/?spawn=entrance");

    expect(await getCoinCount(page)).toBe(0);

    const initialCoins = await listCoins(page);
    expect(initialCoins.length).toBeGreaterThan(8);

    // Nearby coins fly to the hero, so a pickup can bring neighbours with it: take two coins
    // far apart and check the count against what actually left the list.
    const firstCoin = initialCoins[0];
    const distance = (coin: (typeof initialCoins)[number]) =>
      Math.hypot(coin.position.x - firstCoin.position.x, coin.position.z - firstCoin.position.z);
    const secondCoin = initialCoins.reduce((far, coin) => (distance(coin) > distance(far) ? coin : far));
    expect(distance(secondCoin)).toBeGreaterThan(10);

    await collectCoin(page, firstCoin.id);
    await page.waitForFunction(() => (window as any).__KINEMA__.getCollectibleCount() >= 1, undefined, { timeout: 10_000 });
    await page.waitForTimeout(600);

    let remaining = await listCoins(page);
    expect(remaining.some((coin) => coin.id === firstCoin.id)).toBe(false);
    expect(await getCoinCount(page)).toBe(initialCoins.length - remaining.length);
    const afterFirst = remaining.length;

    await collectCoin(page, secondCoin.id);
    await page.waitForFunction(
      (id) => !(window as any).__KINEMA__.listCollectibles().some((coin: { id: string }) => coin.id === id),
      secondCoin.id,
      { timeout: 10_000 },
    );
    await page.waitForTimeout(600);

    remaining = await listCoins(page);
    expect(remaining.length).toBeLessThan(afterFirst);
    expect(await getCoinCount(page)).toBe(initialCoins.length - remaining.length);
  });

  test("direct station loads spawn only that station's coin subset", async ({ page }) => {
    await waitForRuntimeReady(page, "/?station=door");

    expect(await getCoinCount(page)).toBe(0);
    const stationCoins = await listCoins(page);
    expect(stationCoins.length).toBeGreaterThan(0);
    expect(stationCoins.every((coin) => coin.station === "door")).toBe(true);
  });
});
