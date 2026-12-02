/**
 * The trailer's gameplay shots. Each one is the real game, steered frame by frame.
 *
 *   npm run dev                                   (in another terminal)
 *   node trailer/capture/shots.mjs [shot ...]     (no names = every shot)
 *
 * Footage lands in trailer/footage/<shot>.mp4 at 1920x1080, 30 fps.
 */
import { spawnSync } from "node:child_process";
import { creatures, ease, find, frame, launch, lerp, openEditor, openGame, plat, record, teleport } from "./rig.mjs";

const SLOW = 17; // ms of game time per captured frame: half-speed slow motion

/** Has the hero walked past the edge of `from` on the way to `to`? Time to jump. */
function leaving(state, from, to, margin = 0.25) {
  const dx = to.x - state.x;
  const dz = to.z - state.z;
  const d = Math.hypot(dx, dz) || 1;
  const aheadX = state.x + (dx / d) * margin;
  const aheadZ = state.z + (dz / d) * margin;
  return Math.abs(aheadX - from.x) > from.hx || Math.abs(aheadZ - from.z) > from.hz;
}
const over = (state, p, inset = 0.4) =>
  Math.abs(state.x - p.x) < p.hx - inset && Math.abs(state.z - p.z) < p.hz - inset;

const SHOTS = {
  /** Dive out of the sky onto the start island, then run the stepping stones. */
  async open(browser) {
    const page = await openGame(browser, "/?station=adventure");
    const names = ["Start", "Stone1", "Stone2", "Stone3", "Stone4", "Landing"];
    const route = [];
    for (const name of names) route.push(await plat(page, `Adventure${name}_col`));
    const start = route[0];
    await page.evaluate(
      ({ x, y, z }) => {
        window.__KINEMA__.teleportPlayer({ x, y, z });
        window.__KINEMA__.setCameraLook(1.25, 0.5);
      },
      { x: start.x, y: start.top + 50, z: start.z + 2.6 },
    );
    await page.waitForTimeout(120);

    let leg = 1;
    let landedAt = -1;
    let state = { grounded: false };
    await record(page, "open", 420, async (f) => {
      if (landedAt < 0) {
        // The fall, in slow motion: the camera swings from overhead to behind the hero.
        const t = Math.min(1, f / 125);
        state = await frame(page, { look: [lerp(1.25, 0.3, ease(t)), lerp(0.5, 0.12, ease(t))] });
        if (state.grounded && f > 20) landedAt = f;
        return SLOW;
      }
      const since = f - landedAt;
      const target = route[leg];
      const from = route[leg - 1];
      const jump = since > 12 && state.grounded && leaving(state, from, target);
      state = await frame(page, {
        look: [lerp(0.3, 0.2, ease(Math.min(1, since / 40))), lerp(0.12, 0.3, ease(Math.min(1, since / 90)))],
        to: since > 12 ? { x: target.x, z: target.z } : null,
        sprint: true,
        jump,
      });
      if (state.grounded && over(state, target) && leg < route.length - 1) leg++;
      if (leg === route.length - 1 && over(state, target, 1.2)) return "stop";
      return undefined;
    });
    console.log("open: landed at frame", landedAt);
    await page.context().close();
  },

  /** Grab the rope off the ledge, pump the swing, and launch over the gap to the garden. */
  async rope(browser) {
    const page = await openGame(browser, "/?station=adventure");
    const ledge = await plat(page, "AdventureLedge_col");
    const garden = await plat(page, "AdventureGarden_col");
    await teleport(page, { x: ledge.x, y: ledge.top + 0.75, z: ledge.z - 0.2 });
    let phase = "walk";
    let swings = 0;
    let lastVz = 0;
    let launched = -1;
    const log = [];
    await record(page, "rope", 330, async (f) => {
      const cmd = { look: [0.12, lerp(1.15, 0.75, ease(Math.min(1, f / 200)))] };
      if (phase === "walk") {
        cmd.to = { x: ledge.x, z: ledge.z - 3 };
        cmd.power = 0.6;
        cmd.interact = f > 8 && f % 6 < 3;
      } else if (phase === "swing") {
        // Pump with the swing: push the way the hero is already going.
        cmd.to = { x: ledge.x, z: ledge.z + (lastVz <= 0 ? -30 : 30) };
      } else {
        cmd.to = { x: garden.x + 8, z: garden.z + 3 };
      }
      const hero = await frame(page, cmd);
      if (phase === "walk" && hero.mode === "rope") phase = "swing";
      if (phase === "swing") {
        if (lastVz > 0 && hero.vz <= 0) swings++;
        // Let go on a fast forward pass, rising.
        if (swings >= 2 && hero.vz < -5.5 && hero.vy > 0.5) {
          await frame(page, { ...cmd, jump: true });
          phase = "fly";
          launched = f;
        }
        lastVz = hero.vz;
      }
      if (f % 10 === 0) log.push(`${f}:${phase} z${hero.z.toFixed(1)} y${hero.y.toFixed(1)} vz${hero.vz.toFixed(1)}`);
      if (phase === "fly" && hero.grounded && f > launched + 10) phase = "landed";
      if (phase === "landed" && f > launched + 75) return "stop";
      return undefined;
    });
    console.log(log.join(" | "), "launched", launched);
    await page.context().close();
  },

  /** Jump on the garden trampoline and ride the bounce up to the perch. */
  async bounce(browser) {
    const page = await openGame(browser, "/?station=adventure");
    const garden = await plat(page, "AdventureGarden_col");
    const perch = await plat(page, "AdventurePerch_col");
    const pad = await find(page, "Trampoline", 0);
    await teleport(page, { x: pad.x - 2.9, y: garden.top + 1.2, z: pad.z + 1.6 });
    let phase = "run";
    const log = [];
    await record(page, "bounce", 210, async (f) => {
      const cmd = { look: [lerp(0.1, 0.28, ease(Math.min(1, f / 120))), lerp(0.95, 0.35, ease(Math.min(1, f / 150)))], sprint: true };
      const before = await page.evaluate(() => window.__T.state());
      if (phase === "run") {
        cmd.to = { x: pad.x, z: pad.z };
        const d = Math.hypot(before.x - pad.x, before.z - pad.z);
        cmd.jump = d < 2.3 && d > 1.2 && before.grounded;
        if (before.vy > 8) phase = "up";
      } else {
        cmd.to = { x: perch.x, z: perch.z - 0.4 };
        if (phase === "up" && before.grounded && before.y > perch.top) phase = "top";
      }
      const hero = await frame(page, cmd);
      if (f % 10 === 0) log.push(`${f}:${phase} y${hero.y.toFixed(1)} vy${hero.vy.toFixed(1)}`);
      return undefined;
    });
    console.log(log.join(" | "));
    await page.context().close();
  },

  /** Chompers give chase across the meadow; the hero turns and stomps one flat. */
  async chase(browser) {
    const page = await openGame(browser, "/?station=adventure");
    const garden = await plat(page, "AdventureGarden_col");
    await teleport(page, { x: garden.x - 3, y: garden.top + 1.2, z: garden.z + 3.2 });
    let phase = "bait";
    let stompAt = -1;
    const log = [];
    await record(page, "chase", 330, async (f) => {
      const everyone = await creatures(page);
      const squashed = everyone.some((c) => c.mode === "squashed");
      const all = everyone.filter((c) => c.species === "chomper" && c.mode !== "squashed");
      const hero = await page.evaluate(() => window.__T.state());
      const near = all
        .map((c) => ({ ...c, d: Math.hypot(c.position.x - hero.x, c.position.z - hero.z) }))
        .sort((a, b) => a.d - b.d)[0];
      const cmd = { look: [0.2, lerp(2.5, 2.0, ease(Math.min(1, f / 200)))], sprint: true };
      if (phase === "bait") {
        // Stand a moment so a chomper notices and charges; meet it rather than outrun it.
        if (f > 24 || (near && near.d < 5)) phase = "turn";
      } else if (phase === "turn") {
        if (near) cmd.to = { x: near.position.x, z: near.position.z };
        cmd.sprint = false;
        cmd.power = near && near.d < 6 ? 0.45 : 1;
        cmd.jump = Boolean(near && near.d < 2.5 && hero.grounded);
        if (!hero.grounded && hero.vy > 2) phase = "air";
      } else if (phase === "air") {
        if (near) cmd.to = { x: near.position.x, z: near.position.z };
        cmd.jump = hero.vy > 0;
        if (squashed && stompAt < 0) stompAt = f;
        // Missed: line up and jump again.
        if (hero.grounded) phase = stompAt < 0 ? "turn" : "done";
      } else {
        cmd.to = { x: garden.x + 2, z: garden.z + 1 };
      }
      await frame(page, cmd);
      if (f % 10 === 0) log.push(`${f}:${phase} ${near ? near.mode : "-"} d${near ? near.d.toFixed(1) : "-"} s${stompAt}`);
      return undefined;
    });
    console.log(log.join(" | "));
    console.log("creature sample", JSON.stringify((await creatures(page))[0]));
    await page.context().close();
  },

  /** Tear down the corridor in the buggy. */
  async buggy(browser) {
    const page = await openGame(browser, "/?spawn=vehicles", { zoom: 1.7 });
    await teleport(page, { x: 8.6, y: 1, z: 11.2 });
    await page.waitForTimeout(400);
    await page.evaluate(() => window.__KINEMA__.enterVehicle("car-1"));
    await page.waitForTimeout(900);
    const log = [];
    await record(page, "buggy", 170, async (f) => {
      const turn = f > 62 && f < 80 ? { left: true, moveX: -1 } : f > 92 && f < 122 ? { right: true, moveX: 1 } : f > 134 && f < 150 ? { left: true, moveX: -1 } : {};
      await frame(page, { vehicle: { forward: f > 8, moveY: f > 8 ? 1 : 0, sprint: f > 40, ...turn } });
      if (f % 15 === 0) {
        const v = await page.evaluate(() => window.__KINEMA__.getVehicleState("car-1"));
        log.push(`${f}:${v.active} ${v.position.x.toFixed(1)},${v.position.y.toFixed(1)},${v.position.z.toFixed(1)}`);
      }
      return undefined;
    });
    console.log(log.join(" | "));
    await page.context().close();
  },

  /** Take the drone up and out over the corridor. */
  async drone(browser) {
    const page = await openGame(browser, "/?spawn=vehicles", { zoom: 1.5 });
    await teleport(page, { x: -10, y: 1, z: 11.6 });
    await page.waitForTimeout(400);
    await page.evaluate(() => window.__KINEMA__.enterVehicle("drone-1"));
    await page.waitForTimeout(900);
    const log = [];
    await record(page, "drone", 200, async (f) => {
      const up = f > 6 && f < 110;
      await frame(page, {
        vehicle: {
          altitudeUp: up,
          vehicleVertical: up ? 1 : 0,
          forward: f > 40,
          moveY: f > 40 ? 1 : 0,
          sprint: f > 90,
          right: f > 150 && f < 200,
          moveX: f > 150 && f < 200 ? 1 : 0,
        },
      });
      if (f % 15 === 0) {
        const v = await page.evaluate(() => window.__KINEMA__.getVehicleState("drone-1"));
        log.push(`${f}:${v.active} ${v.position.x.toFixed(1)},${v.position.y.toFixed(1)},${v.position.z.toFixed(1)}`);
      }
      return undefined;
    });
    console.log(log.join(" | "));
    await page.context().close();
  },

  /**
   * The level editor in one take: place a tree, a critter and a coin on the starter scene,
   * click Play, then run the course to the goal and light it.
   */
  async build(browser) {
    const page = await openEditor(browser);
    const el = (selector) => async () => {
      const box = await page.locator(selector).first().boundingBox();
      return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    };
    const world = (x, y, z) => () => page.evaluate((point) => window.__KINEMA__.worldToScreen(point), { x, y, z });
    const click = async () => {
      await page.mouse.down();
      await page.mouse.up();
    };
    // [frames to travel, where to, frames to rest after the click]
    const moves = [
      [26, el('.ke-brush-tab[data-category="nature"]'), 5],
      [16, el('.ke-brush-item[data-brush="tree"]'), 5],
      [28, world(6.5, 0, 2), 12],
      [26, el('.ke-brush-tab[data-category="creatures"]'), 5],
      [16, el('.ke-brush-item[data-brush="critter"]'), 5],
      [26, world(-5.5, 0, 5), 12],
      [26, el('.ke-brush-tab[data-category="play"]'), 5],
      [16, el('.ke-brush-item[data-brush="coin"]'), 5],
      [26, world(0, 0, 1.4), 14],
      [30, el(".ke-btn-play"), 3],
    ];
    let cursor = { x: 1180, y: 760 };
    await page.mouse.move(cursor.x, cursor.y);
    let move = 0;
    let moveStart = 8;
    let from = cursor;
    let target = null;
    let phase = "build";
    let playStart = 0;
    let base = 0;
    let lit = -1;
    const log = [];
    await record(page, "build", 900, async (f) => {
      if (phase === "build") {
        if (f < moveStart) return undefined;
        const [travel, where, rest] = moves[move];
        if (f === moveStart) target = await where();
        const t = Math.min(1, (f - moveStart) / travel);
        cursor = { x: lerp(from.x, target.x, ease(t)), y: lerp(from.y, target.y, ease(t)) };
        await page.mouse.move(cursor.x, cursor.y);
        if (f === moveStart + travel + 1) await click();
        if (f === moveStart + travel + 4) await page.evaluate(() => window.__cursorUp());
        if (f >= moveStart + travel + rest) {
          from = cursor;
          move += 1;
          moveStart = f + 1;
          if (move === moves.length) phase = "press";
        }
        return undefined;
      }
      if (phase === "press") {
        log.push(`play clicked just before ${f}`);
        await page.evaluate(() => window.__cursorHide());
        phase = "load";
        return undefined;
      }
      if (phase === "load") {
        const ready = await page.evaluate(
          () => window.__KINEMA__.getEditorState()?.playing === true && window.__KINEMA__.player.isGrounded === true,
        );
        if (ready) {
          phase = "play";
          playStart = f + 18;
          base = (await page.evaluate(() => window.__T.state())).y;
          log.push(`playing at ${f}, base ${base.toFixed(2)}`);
        }
        return undefined;
      }
      const hero = await page.evaluate(() => window.__T.state());
      const t = f - playStart;
      const cmd = { look: [0.24, lerp(0.32, 0, ease(Math.min(1, Math.max(0, t) / 120)))], sprint: true };
      // The hero has settled by now: this is how high the ground reads.
      if (t === 0) base = hero.y;
      const height = hero.y - base;
      if (phase === "play" && t >= 0) {
        if (height < 0.5) {
          // On the ground: down the coin trail, and jump for the step at its foot.
          cmd.to = { x: 0, z: -1.6 };
          cmd.jump = hero.z < 1.75 && hero.z > 0.4;
        } else if (height < 1.5) {
          cmd.to = { x: 0, z: -5 };
          cmd.jump = hero.z < -1.7 || !hero.grounded;
        } else {
          cmd.to = { x: 0, z: -6.1 };
          if (hero.grounded && hero.z < -5.7) phase = "light";
        }
      } else if (phase === "light") {
        // Hold F at the beacon while the camera comes round to show the hero's face.
        if (lit < 0) {
          lit = f;
          await page.evaluate(() => window.__KINEMA__.simulateHoldInteract(240));
        }
        const turn = ease(Math.min(1, (f - lit) / 70));
        await page.evaluate(([pitch, yaw]) => window.__KINEMA__.setCameraLook(pitch, yaw), [lerp(0.24, 0.12, turn), lerp(0, 1.8, turn)]);
        if (f % 15 === 0) log.push(`${f}:light`);
        return f > lit + 300 ? "stop" : undefined;
      }
      await frame(page, cmd);
      if (f % 15 === 0) log.push(`${f}:${phase} ${hero.x.toFixed(1)},${height.toFixed(1)},${hero.z.toFixed(1)} g${hero.grounded ? 1 : 0}`);
      return undefined;
    });
    console.log(log.join(" | "));
    await page.context().close();
  },
};

const wanted = process.argv.slice(2);
const browser = await launch();
for (const [name, shot] of Object.entries(SHOTS)) {
  if (wanted.length > 0 && !wanted.includes(name)) continue;
  await shot(browser);
  // A contact sheet of every 15th frame, for a quick look.
  spawnSync("ffmpeg", [
    "-y", "-loglevel", "error", "-i", `trailer/footage/${name}.mp4`,
    "-vf", "select='not(mod(n,15))',scale=480:-1,tile=6x5", "-frames:v", "1", `trailer/footage/${name}-sheet.jpg`,
  ]);
}
await browser.close();
