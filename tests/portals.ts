import { expect, type Page, test } from "@playwright/test";

type Vec3 = { x: number; y: number; z: number };
type PortalState = { warps: number; playerWarps: number; portals: Array<{ position: Vec3; normal: Vec3 }> };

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

  test("the camera rides through the doorway ring without a cut", async ({ page }) => {
    const { portals } = await portalState(page);
    const [entry, exit] = portals; // entry faces +Z, exit faces -X: a quarter turn about up
    type Sample = { warps: number; position: Vec3; forward: Vec3 };
    const samples: Sample[] = await page.evaluate(async (p) => {
      const api = (window as any).__KINEMA__;
      api.setCameraLook(-0.2, 0);
      api.forcePlayerPosition({ x: p.x, y: p.y - 0.3, z: p.z + 3.5 });
      await new Promise((r) => setTimeout(r, 500));
      api.simulateMove(0, 1, 240);
      const out: Sample[] = [];
      const start = api.getPortals().playerWarps;
      return new Promise<Sample[]>((resolve) => {
        const tick = () => {
          const warps = api.getPortals().playerWarps - start;
          out.push({ warps, ...api.getCameraPose() });
          if ((warps > 0 && out.filter((s) => s.warps > 0).length >= 3) || out.length > 900) resolve(out);
          else requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
      });
    }, entry.position);

    const after = samples.findIndex((s) => s.warps > 0);
    expect(after).toBeGreaterThan(0);
    const before = samples[after - 1];
    const next = samples[after];
    // Carry the pre-warp camera through the rings: relative to the entry, (x, y, z) -> (z, y, -x).
    const rel = { x: before.position.x - entry.position.x, z: before.position.z - entry.position.z };
    const expected = {
      x: exit.position.x + rel.z,
      y: before.position.y + (exit.position.y - entry.position.y),
      z: exit.position.z - rel.x,
    };
    const jump = Math.hypot(
      next.position.x - expected.x,
      next.position.y - expected.y,
      next.position.z - expected.z,
    );
    expect(jump).toBeLessThan(0.6);
    const turnedForward = { x: before.forward.z, y: before.forward.y, z: -before.forward.x };
    const alignment =
      turnedForward.x * next.forward.x + turnedForward.y * next.forward.y + turnedForward.z * next.forward.z;
    expect(alignment).toBeGreaterThan(Math.cos((8 * Math.PI) / 180));
  });

  test("falling into the floor ring drops out of the ceiling ring", async ({ page }) => {
    const { portals } = await portalState(page);
    const floor = portals[2];
    const ceiling = portals[3];
    await page.evaluate((p) => (window as any).__KINEMA__.forcePlayerPosition({ x: p.x, y: p.y + 2.5, z: p.z }), floor.position);
    const looped = await page.evaluate(
      // Wall-clock budget: the software renderer runs the fall at a fraction of real time.
      (c) => (window as any).__KINEMA__.waitFor(`p.y > ${c.y - 2.5}`, 20_000),
      ceiling.position,
    );
    expect(looped).toBe(true);
  });

  test("the launcher keeps balls flying through the rings", async ({ page }) => {
    const before = (await portalState(page)).warps;
    await page.waitForFunction((n) => (window as any).__KINEMA__.getPortals().warps > n, before, { timeout: 15_000 });
  });
});
