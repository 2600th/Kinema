/**
 * Frame-stepped capture of the running game for the trailer.
 *
 * The page's clock is taken over (Playwright's fake timers), so the game only advances when
 * the script says so: step one thirtieth of a second, take a screenshot, repeat. Every frame
 * is rendered in full on the real GPU however long it takes, so the footage has no dropped
 * frames, and each shot can steer the hero and the camera frame by frame.
 */
import { mkdirSync, rmSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { chromium } from "@playwright/test";

export const BASE = "http://localhost:5173";
export const FPS = 30;
export const SIZE = { width: 1920, height: 1080 };

export async function launch() {
  return chromium.launch({
    headless: true,
    args: ["--use-angle=d3d11", "--enable-gpu", "--enable-unsafe-webgpu", "--ignore-gpu-blocklist"],
  });
}

const HIDE_HUD = `
  .hud-objective-region, .hud-prompt, .kinema-ui-hint, .hud-crosshair, #hud-hold,
  .hud-stat-chip, .hud-damage-overlay, .touch-controls-container { display: none !important; }
`;

/** A page with the clock taken over. `zoom` renders a larger frame that `record` crops to 1080p. */
async function openPage(browser, path, zoom) {
  const viewport = { width: Math.round(SIZE.width * zoom), height: Math.round(SIZE.height * zoom) };
  const context = await browser.newContext({ viewport, deviceScaleFactor: 1 });
  const page = await context.newPage();
  await page.clock.install();
  page.on("pageerror", (error) => console.log("PAGEERR", String(error).slice(0, 200)));
  await page.addInitScript(() => {
    localStorage.setItem("kinema_editor_help_seen", "1");
    // Footage is stepped at 30 fps on purpose; the renderer must not read that as a slow machine.
    localStorage.setItem("kinema.user-settings.v1", JSON.stringify({ dynamicResolution: false }));
  });
  await page.goto(BASE + path, { waitUntil: "domcontentloaded" });
  return page;
}

/**
 * Open a level and wait until the hero stands on the ground. With `zoom` above 1 the shot is
 * a crop of a larger frame: a real telephoto, for subjects the play camera keeps small.
 */
export async function openGame(browser, path, { hud = false, zoom = 1 } = {}) {
  const page = await openPage(browser, path, zoom);
  await page.waitForFunction(() => Boolean(window.__KINEMA__), undefined, { timeout: 90000 });
  await page.evaluate(() => window.__KINEMA__.waitFor("p.isGrounded === true", 60000));
  await page.mouse.click(960, 540);
  if (!hud) await page.addStyleTag({ content: HIDE_HUD });
  await page.evaluate(DIRECTOR);
  return page;
}

/** Open the level editor on its starter scene, with a cursor the footage can show. */
export async function openEditor(browser) {
  const page = await openPage(browser, "/", 1);
  await page.getByRole("button", { name: "Create Level" }).click({ timeout: 60000 });
  await page.locator(".ke-toolbar-main").waitFor({ state: "visible", timeout: 60000 });
  await page.waitForFunction(() => window.__KINEMA__?.getEditorState?.()?.active === true, undefined, { timeout: 60000 });
  await page.evaluate(DIRECTOR);
  await page.evaluate(() => {
    const cursor = document.createElement("div");
    cursor.id = "trailer-cursor";
    cursor.innerHTML =
      '<svg width="46" height="46" viewBox="0 0 24 24"><path d="M5 3l14 8-6.2 1.6L9.6 19z" fill="#fff" stroke="#1b2140" stroke-width="1.6" stroke-linejoin="round"/></svg>';
    cursor.style.cssText =
      "position:fixed;left:0;top:0;z-index:999999;pointer-events:none;transform-origin:10px 6px;transform:translate(-100px,-100px);filter:drop-shadow(0 3px 4px rgba(0,0,0,.35))";
    document.body.append(cursor);
    let x = -100;
    let y = -100;
    let pressed = 1;
    const place = () => {
      cursor.style.transform = "translate(" + (x - 10) + "px," + (y - 6) + "px) scale(" + pressed + ")";
    };
    addEventListener("mousemove", (event) => { x = event.clientX; y = event.clientY; place(); }, true);
    addEventListener("mousedown", () => { pressed = 0.78; place(); }, true);
    window.__cursorUp = () => { pressed = 1; place(); };
    window.__cursorHide = () => { cursor.style.display = "none"; };
  });
  return page;
}

/**
 * Record `frames` frames into footage/<name>.mp4. `each(frame, page)` runs before every
 * frame and is where a shot sets input and camera. `focus` is where a zoomed shot's crop sits in
 * the larger frame: [0.5, 0.5] is the middle.
 */
export async function record(page, name, frames, each = async () => {}, { focus = [0.5, 0.5] } = {}) {
  const dir = `trailer/footage/.frames-${name}`;
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  await page.clock.pauseAt(await page.evaluate(() => Date.now() + 400));
  const viewport = page.viewportSize();
  const clip =
    viewport.width > SIZE.width
      ? { x: Math.round((viewport.width - SIZE.width) * focus[0]), y: Math.round((viewport.height - SIZE.height) * focus[1]), ...SIZE }
      : undefined;
  const started = Date.now();
  for (let frame = 0; frame < frames; frame++) {
    // A shot may ask for a shorter step: 17 ms a frame plays back as half-speed slow motion.
    const step = (await each(frame, page)) ?? (frame % 3 === 0 ? 34 : 33);
    if (step === "stop") {
      frames = frame;
      break;
    }
    await page.clock.runFor(step);
    await page.screenshot({ path: `${dir}/${String(frame).padStart(5, "0")}.jpg`, type: "jpeg", quality: 94, clip });
  }
  console.log(`${name}: ${frames} frames in ${((Date.now() - started) / 1000).toFixed(1)} s`);
  const encode = spawnSync(
    "ffmpeg",
    ["-y", "-loglevel", "error", "-framerate", String(FPS), "-i", `${dir}/%05d.jpg`]
      .concat(["-c:v", "libx264", "-crf", "14", "-preset", "medium", "-pix_fmt", "yuv420p"])
      .concat(["-g", "15", "-movflags", "+faststart", `trailer/footage/${name}.mp4`]),
    { stdio: "inherit" },
  );
  if (encode.status !== 0) throw new Error(`ffmpeg failed for ${name}`);
  await page.clock.resume();
}

/**
 * Page-side helpers. `window.__T.frame(cmd)` is called once per captured frame: it aims the
 * camera, turns a world-space target into the camera-relative stick the game expects, holds
 * the buttons asked for, and reports where the hero is.
 */
const DIRECTOR = `(() => {
  const api = window.__KINEMA__;
  const held = {};
  window.__T = {
    plat(name) {
      const o = api.scene.getObjectByName(name);
      o.geometry.computeBoundingBox();
      const b = o.geometry.boundingBox;
      return { x: o.position.x, z: o.position.z, top: o.position.y + b.max.y, hx: (b.max.x - b.min.x) / 2, hz: (b.max.z - b.min.z) / 2 };
    },
    /** World position of the first object with this name. */
    find(name, nth = 0) {
      const found = [];
      api.scene.traverse((o) => { if (o.name === name) found.push(o); });
      const o = found[nth];
      if (!o) return null;
      const w = o.getWorldPosition(new o.position.constructor());
      return { x: w.x, y: w.y, z: w.z };
    },
    state() {
      const p = api.player.position;
      const pl = api.player;
      const v = pl.velocity;
      return { x: p.x, y: p.y, z: p.z, grounded: pl.isGrounded, vx: v.x, vy: v.y, vz: v.z, mode: pl.state };
    },
    frame(cmd) {
      if (cmd.look) api.setCameraLook(cmd.look[0], cmd.look[1]);
      const p = api.player.position;
      const input = {};
      if (cmd.to) {
        const f = api.getCameraPose().forward;
        const fl = Math.hypot(f.x, f.z) || 1;
        const fx = f.x / fl, fz = f.z / fl;
        let dx = cmd.to.x - p.x, dz = cmd.to.z - p.z;
        const d = Math.hypot(dx, dz);
        if (d > 0.05) {
          dx /= d; dz /= d;
          const power = cmd.power ?? 1;
          input.moveY = (dx * fx + dz * fz) * power;
          input.moveX = (dx * -fz + dz * fx) * power;
          input.forward = input.moveY > 0.3; input.backward = input.moveY < -0.3;
          input.right = input.moveX > 0.3; input.left = input.moveX < -0.3;
        }
      }
      // A button is "pressed" only on the first frame it is held.
      for (const key of ["jump", "interact", "primary", "crouch"]) {
        const down = Boolean(cmd[key]);
        input[key] = down;
        if (key !== "crouch" || down) input[key + "Pressed"] = down && !held[key];
        held[key] = down;
      }
      if (cmd.sprint) input.sprint = true;
      if (cmd.raw) Object.assign(input, cmd.raw);
      if (cmd.vehicle) api.simulateVehicleInput({ ...input, ...cmd.vehicle }, 3);
      else api.simulateInput(input, 3);
      return window.__T.state();
    },
  };
})()`;

/** One director frame: see DIRECTOR. Returns the hero's state. */
export const frame = (page, cmd) => page.evaluate((cmd) => window.__T.frame(cmd), cmd);
export const plat = (page, name) => page.evaluate((name) => window.__T.plat(name), name);
export const find = (page, name, nth = 0) => page.evaluate(([name, nth]) => window.__T.find(name, nth), [name, nth]);
export const creatures = (page) => page.evaluate(() => window.__KINEMA__.listCreatures());

/** Hold an input for the next captured frame (the game counts render frames, two per capture). */
export const hold = (page, input) =>
  page.evaluate((input) => window.__KINEMA__.simulateInput(input, 3), input);

export const look = (page, pitch, yaw) =>
  page.evaluate(({ pitch, yaw }) => window.__KINEMA__.setCameraLook(pitch, yaw), { pitch, yaw });

export const teleport = (page, position) =>
  page.evaluate(async (position) => {
    window.__KINEMA__.teleportPlayer(position);
    await window.__KINEMA__.waitFor("p.isGrounded === true", 6000);
  }, position);

/** Stand on a named platform, offset from its centre. */
export const standOn = (page, name, dx = 0, dz = 0) =>
  page.evaluate(
    async ({ name, dx, dz }) => {
      const api = window.__KINEMA__;
      const platform = api.scene.getObjectByName(name);
      platform.geometry.computeBoundingBox();
      const top = platform.position.y + platform.geometry.boundingBox.max.y;
      api.teleportPlayer({ x: platform.position.x + dx, y: top + 1.2, z: platform.position.z + dz });
      await api.waitFor("p.isGrounded === true", 6000);
    },
    { name, dx, dz },
  );

export const lerp = (a, b, t) => a + (b - a) * t;
export const ease = (t) => t * t * (3 - 2 * t);
