import { expect, type Page, test } from "@playwright/test";

type Vec3 = { x: number; y: number; z: number };
type PortalState = { warps: number; portals: Array<{ position: Vec3; normal: Vec3 }> };

async function waitForReady(page: Page): Promise<void> {
  await page.goto("/?station=portals", { waitUntil: "domcontentloaded" });
  await page.locator("canvas").waitFor({ state: "visible", timeout: 60_000 });
  await page.waitForFunction(() => Boolean((window as any).__KINEMA__), undefined, { timeout: 60_000 });
  const grounded = await page.evaluate(() => (window as any).__KINEMA__.waitFor("p.isGrounded === true", 60_000));
  expect(grounded).toBe(true);
}

async function portalState(page: Page): Promise<PortalState> {
  return page.evaluate(() => (window as any).__KINEMA__.getPortals());
}

test.describe("Warp rings", () => {
  test.beforeEach(async ({ page }) => {
    await waitForReady(page);
  });

  test("builds two linked pairs", async ({ page }) => {
    const state = await portalState(page);
    expect(state.portals.length).toBe(4);
  });

  test("walking into the doorway ring comes out of its partner", async ({ page }) => {
    const { portals } = await portalState(page);
    const [entry, exit] = portals; // entry faces +Z, exit faces -X
    await page.evaluate(
      (p) => {
        const api = (window as any).__KINEMA__;
        // Camera behind the hero looking down -Z, so "forward" walks straight into the ring.
        api.setCameraLook(-0.2, 0);
        api.forcePlayerPosition({ x: p.x, y: p.y - 0.3, z: p.z + 2.5 });
        api.simulateMove(0, 1, 120);
      },
      entry.position,
    );
    // Only a warp can carry the hero from the left ring (x = -9) to the right side of the bay.
    const emerged = await page.evaluate(
      (exitPos) => (window as any).__KINEMA__.waitFor(`p.x > ${exitPos.x - 6}`, 10_000),
      exit.position,
    );
    expect(emerged).toBe(true);
  });

  test("falling into the floor ring drops out of the ceiling ring", async ({ page }) => {
    const { portals } = await portalState(page);
    const floor = portals[2];
    const ceiling = portals[3];
    await page.evaluate((p) => (window as any).__KINEMA__.forcePlayerPosition({ x: p.x, y: p.y + 2.5, z: p.z }), floor.position);
    const looped = await page.evaluate(
      (c) => (window as any).__KINEMA__.waitFor(`p.y > ${c.y - 2.5}`, 4_000),
      ceiling.position,
    );
    expect(looped).toBe(true);
  });

  test("the launcher keeps balls flying through the rings", async ({ page }) => {
    const before = (await portalState(page)).warps;
    await page.waitForFunction((n) => (window as any).__KINEMA__.getPortals().warps > n, before, { timeout: 15_000 });
  });
});
