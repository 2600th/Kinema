import { expect, test } from "@playwright/test";

test("Sky Garden Run boots with its route, hazards, creatures and objectives", async ({ page }) => {
  test.setTimeout(180_000);

  await page.goto("/?station=adventure", { waitUntil: "domcontentloaded" });
  await page.locator("canvas").waitFor({ state: "visible", timeout: 60_000 });
  await page.waitForFunction(() => Boolean((window as any).__KINEMA__), undefined, { timeout: 60_000 });
  const grounded = await page.evaluate(() => (window as any).__KINEMA__.waitFor("p.isGrounded === true", 60_000));
  expect(grounded).toBe(true);

  const state = await page.evaluate(() => {
    const api = (window as any).__KINEMA__;
    return {
      coins: api.listCollectibles().length,
      hazards: api.listHazards().length,
      creatures: api.listCreatures().length,
      health: api.getHealth().current,
      platforms: ["Start", "Landing", "Ferry", "Puzzle", "Ledge", "Garden", "Bridge", "Summit"].map((name) =>
        Boolean(api.scene.getObjectByName(`Adventure${name}_col`)),
      ),
    };
  });
  expect(state.coins).toBeGreaterThanOrEqual(30);
  expect(state.hazards).toBe(3);
  expect(state.creatures).toBeGreaterThan(0);
  expect(state.health).toBe(3);
  expect(state.platforms.every(Boolean)).toBe(true);
  await expect(page.locator(".hud-objective-card")).toContainText("Hop the stones");

  // Standing on the landing island activates the first checkpoint and moves the objective on.
  await page.evaluate(() => {
    const api = (window as any).__KINEMA__;
    const landing = api.scene.getObjectByName("AdventureLanding_col");
    // The island is 1.2 m thick; stand on its top.
    api.teleportPlayer({ x: landing.position.x, y: landing.position.y + 0.6 + 0.75, z: landing.position.z - 0.5 });
  });
  await expect(page.locator(".hud-objective-card")).toContainText("Light the beacon", { timeout: 60_000 });

  // At the lip of the ledge the rope is within reach.
  await page.evaluate(() => {
    const api = (window as any).__KINEMA__;
    const ledge = api.scene.getObjectByName("AdventureLedge_col");
    // The ledge block is 4.4 m tall and 3 m deep; stand near its far lip.
    api.teleportPlayer({ x: ledge.position.x, y: ledge.position.y + 2.2 + 0.75, z: ledge.position.z - 1.1 });
  });
  await expect(page.locator("#hud-prompt")).toContainText("Grab Rope", { timeout: 60_000 });
});
