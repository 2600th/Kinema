/**
 * Retake the README screenshots from the running game, on this machine's real GPU.
 *
 *   npm run dev            (in another terminal)
 *   node scripts/readme-screenshots.mjs [outDir] [name ...]
 *
 * Writes 1600x900 WebP files to docs/readme (or outDir). Name one or more shots to retake only
 * those. Creatures move on their own, so two runs never frame them identically: look at the
 * images before committing them.
 */
import { chromium } from "@playwright/test";
import sharp from "sharp";

const BASE = "http://localhost:5173";
const OUT = process.argv[2] ?? "docs/readme";
const only = process.argv.slice(3);

const browser = await chromium.launch({
  headless: true,
  args: ["--use-angle=d3d11", "--enable-gpu", "--enable-unsafe-webgpu", "--ignore-gpu-blocklist"],
});

async function open(path) {
  const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
  await page.addInitScript(() => localStorage.setItem("kinema_editor_help_seen", "1"));
  await page.goto(BASE + path, { waitUntil: "domcontentloaded" });
  return page;
}

/** Wait for the hero to land, then click once: it starts audio and puts the start hint away. */
async function ready(page) {
  await page.waitForFunction(() => Boolean(window.__KINEMA__), undefined, { timeout: 60000 });
  await page.evaluate(() => window.__KINEMA__.waitFor("p.isGrounded === true", 60000));
  await page.mouse.click(800, 450);
}

async function save(page, name) {
  await sharp(await page.screenshot())
    .webp({ quality: 74 })
    .toFile(`${OUT}/${name}.webp`);
  console.log("saved", name);
  await page.close();
}

/** Put the hero at a world position and aim the camera: look = [pitch, yaw]. */
const place = (page, position, look) =>
  page.evaluate(
    async ({ position, look }) => {
      const api = window.__KINEMA__;
      api.teleportPlayer(position);
      await api.waitFor("p.isGrounded === true", 6000);
      api.setCameraLook(look[0], look[1]);
    },
    { position, look },
  );

/** Stand on a named platform, offset from its centre. */
const standOn = (page, name, dx, dz, look) =>
  page.evaluate(
    async ({ name, dx, dz, look }) => {
      const api = window.__KINEMA__;
      const platform = api.scene.getObjectByName(name);
      platform.geometry.computeBoundingBox();
      const top = platform.position.y + platform.geometry.boundingBox.max.y;
      api.teleportPlayer({ x: platform.position.x + dx, y: top + 1.2, z: platform.position.z + dz });
      await api.waitFor("p.isGrounded === true", 6000);
      api.setCameraLook(look[0], look[1]);
    },
    { name, dx, dz, look },
  );

const SHOTS = {
  "main-menu": async () => {
    const page = await open("/");
    await page.getByRole("button", { name: "Create Level" }).waitFor({ timeout: 60000 });
    await page.waitForTimeout(2500);
    return page;
  },
  "sky-garden-run": async () => {
    const page = await open("/?station=adventure");
    await ready(page);
    // Turned a little toward the start tree, where a monkey hangs and the birds have just taken off.
    await standOn(page, "AdventureStart_col", 0.3, 1.2, [0.24, 0.5]);
    await page.waitForTimeout(2600);
    return page;
  },
  "sky-garden-landing": async () => {
    const page = await open("/?station=adventure");
    await ready(page);
    await standOn(page, "AdventureLanding_col", 0.8, 1.6, [0.14, 0.45]);
    await page.waitForTimeout(2500);
    return page;
  },
  "sky-garden-meadow": async () => {
    const page = await open("/?station=adventure");
    await ready(page);
    await standOn(page, "AdventureGarden_col", -9, 5.2, [0.2, 0.55]);
    await page.waitForTimeout(2500);
    return page;
  },
  "station-creature-garden": async () => {
    const page = await open("/?spawn=navigation");
    await ready(page);
    await page.waitForFunction(() => window.__KINEMA__.listCreatures().length > 0, undefined, { timeout: 30000 });
    await place(page, { x: -9, y: 1, z: -185.2 }, [0.2, 0.55]);
    await page.waitForTimeout(2500);
    return page;
  },
  "station-warp-rings": async () => {
    const page = await open("/?spawn=portals");
    await ready(page);
    await place(page, { x: 6, y: 1, z: -215 }, [0.14, -0.85]);
    await page.waitForTimeout(2500);
    return page;
  },
  "station-materials": async () => {
    const page = await open("/?spawn=materials");
    await ready(page);
    await place(page, { x: -3.2, y: 1, z: -103.2 }, [0.2, 0.42]);
    await page.waitForTimeout(2500);
    return page;
  },
  "station-effects": async () => {
    const page = await open("/?spawn=vfx");
    await ready(page);
    await place(page, { x: 1.2, y: 1, z: -143 }, [0.2, -0.2]);
    await page.waitForTimeout(3300);
    return page;
  },
  "ambient-life": async () => {
    const page = await open("/?spawn=entrance");
    await ready(page);
    // Beside a jack-in-the-box by the entrance: it has popped up to look at the hero.
    await place(page, { x: -2.6, y: 0.6, z: 229.2 }, [0.22, 0.95]);
    await page.waitForTimeout(2500);
    return page;
  },
  "station-vehicles": async () => {
    const page = await open("/?spawn=vehicles");
    await ready(page);
    // Stand beside the buggy, get in, and swing the camera round to look down the corridor.
    await place(page, { x: 8.5, y: 1, z: 11.2 }, [0.2, 0.6]);
    await page.waitForTimeout(500);
    await page.keyboard.press("f");
    await page.waitForTimeout(1200);
    await page.evaluate(() => window.__KINEMA__.setCameraLook(0.22, 2.3));
    await page.waitForTimeout(2000);
    return page;
  },
  "showcase-overview": async () => {
    const page = await open("/?spawn=steps");
    await ready(page);
    // Dropped in from above the first station: the whole corridor is in view on the way down.
    await page.evaluate(() => {
      window.__KINEMA__.teleportPlayer({ x: 0, y: 12, z: 238 });
      window.__KINEMA__.setCameraLook(0.3, 0);
    });
    await page.waitForTimeout(520);
    return page;
  },
  "level-editor": async () => {
    const page = await open("/");
    await page.getByRole("button", { name: "Create Level" }).click({ timeout: 60000 });
    await page.waitForSelector(".ke-toolbar-main:not(.ke-hidden)", { timeout: 60000 });
    await page.waitForTimeout(1500);
    await page.click('.ke-tree-row:has(.ke-tree-row-label:text-is("Crate 1"))');
    await page.click('.ke-brush-tab[data-category="creatures"]');
    await page.mouse.move(800, 300);
    await page.waitForTimeout(800);
    return page;
  },
};

for (const [name, stage] of Object.entries(SHOTS)) {
  if (only.length > 0 && !only.includes(name)) continue;
  await save(await stage(), name);
}

await browser.close();
