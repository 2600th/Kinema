import { expect, type Page, test } from "@playwright/test";

type CreatureEntry = {
  species: "critter" | "chomper";
  mode: string;
  position: { x: number; y: number; z: number };
};

type HealthState = { current: number; max: number; invulnerable: boolean };

async function waitForReady(page: Page): Promise<void> {
  await page.goto("/?station=navigation", { waitUntil: "domcontentloaded" });
  await page.locator("canvas").waitFor({ state: "visible", timeout: 60_000 });
  await page.waitForFunction(() => Boolean((window as any).__KINEMA__), undefined, { timeout: 60_000 });
  const grounded = await page.evaluate(() => (window as any).__KINEMA__.waitFor("p.isGrounded === true", 60_000));
  expect(grounded).toBe(true);
  await page.waitForFunction(() => (window as any).__KINEMA__.listCreatures().length > 0, undefined, {
    timeout: 30_000,
  });
}

async function listCreatures(page: Page): Promise<CreatureEntry[]> {
  return page.evaluate(() => (window as any).__KINEMA__.listCreatures());
}

async function firstChomper(page: Page): Promise<CreatureEntry> {
  const chomper = (await listCreatures(page)).find((c) => c.species === "chomper" && c.mode === "patrol");
  expect(chomper).toBeTruthy();
  return chomper as CreatureEntry;
}

test.describe("Creature garden", () => {
  test.beforeEach(async ({ page }) => {
    await waitForReady(page);
  });

  test("spawns critters and chompers on the navmesh", async ({ page }) => {
    const creatures = await listCreatures(page);
    expect(creatures.filter((c) => c.species === "critter").length).toBe(6);
    expect(creatures.filter((c) => c.species === "chomper").length).toBe(3);
  });

  test("a chomper spots the hero and gives chase", async ({ page }) => {
    const chomper = await firstChomper(page);
    await page.evaluate(
      (p) => (window as any).__KINEMA__.forcePlayerPosition({ x: p.x + 3, y: p.y + 1.2, z: p.z }),
      chomper.position,
    );
    // About a second of game time (land, then the alert beat), which the software renderer
    // the suite runs on can stretch well past five seconds of wall time.
    await page.waitForFunction(
      () => (window as any).__KINEMA__.listCreatures().some((c: CreatureEntry) => c.mode === "chase"),
      undefined,
      { timeout: 30_000 },
    );
  });

  test("landing on a chomper flattens it and bounces the hero", async ({ page }) => {
    const chomper = await firstChomper(page);
    await page.evaluate(
      (p) => (window as any).__KINEMA__.forcePlayerPosition({ x: p.x, y: p.y + 2.6, z: p.z }),
      chomper.position,
    );
    // Under a second of game time; the software renderer the suite runs on plays it several
    // times slower, so the budgets are wall-clock generous.
    await page.waitForFunction(
      () => (window as any).__KINEMA__.listCreatures().some((c: CreatureEntry) => c.mode === "squashed"),
      undefined,
      { timeout: 30_000 },
    );
    const bounced = await page.evaluate(() => (window as any).__KINEMA__.waitFor("p.vy > 3", 10_000));
    expect(bounced).toBe(true);
    const health = (await page.evaluate(() => (window as any).__KINEMA__.getHealth())) as HealthState;
    expect(health.current).toBe(health.max);
  });

  test("mushroom caps bounce the hero high", async ({ page }) => {
    const cap = await page.evaluate(() => (window as any).__KINEMA__.getLevelObjectState("BounceMushroom0"));
    expect(cap).toBeTruthy();
    await page.evaluate(
      (p) => (window as any).__KINEMA__.forcePlayerPosition({ x: p.x, y: p.y + 3, z: p.z }),
      cap.position,
    );
    const launched = await page.evaluate(() => (window as any).__KINEMA__.waitFor("p.vy > 8", 20_000));
    expect(launched).toBe(true);
  });

  test("a chomper that catches a hero standing still costs a heart", async ({ page }) => {
    const chomper = await firstChomper(page);
    await page.evaluate(
      (p) => (window as any).__KINEMA__.forcePlayerPosition({ x: p.x + 3, y: p.y + 1.2, z: p.z }),
      chomper.position,
    );
    await page.waitForFunction(() => (window as any).__KINEMA__.getHealth().current < 3, undefined, {
      timeout: 60_000,
    });
  });

  test("walking into a chomper costs a heart", async ({ page }) => {
    const chomper = await firstChomper(page);
    await page.evaluate(
      (p) => (window as any).__KINEMA__.forcePlayerPosition({ x: p.x + 0.4, y: p.y + 1.0, z: p.z }),
      chomper.position,
    );
    await page.waitForFunction(() => (window as any).__KINEMA__.getHealth().current < 3, undefined, {
      timeout: 5_000,
    });
  });
});
