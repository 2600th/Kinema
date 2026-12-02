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
        // Land on open grass, clear of the bounce mushroom at x 6.
        cmd.to = { x: garden.x + 12.5, z: garden.z + 3 };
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
        if (before.vy > 11) phase = "up"; // faster than a jump leaves the ground (8.7): the pad has fired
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

  /**
   * Chompers give chase across the meadow; the hero turns, stomps one flat and keeps clear of the rest.
   * Where the creatures are when a take starts is not repeatable, so takes are rolled until one has a
   * clean stomp with room either side of it for the cut, and a hero who is on the move for the whole
   * clip: a hedge between hero and chomper leaves the hero walking on the spot against it.
   */
  async chase(browser) {
    const LEAD_IN = 36; // frames of the clip before the stomp (see cut.mjs)
    for (let take = 1; take <= 10; take++) {
      const page = await openGame(browser, "/?station=adventure");
      const garden = await plat(page, "AdventureGarden_col");
      const inMeadow = (x, z) => ({
        x: Math.max(garden.x - garden.hx + 2.5, Math.min(garden.x + garden.hx - 2.5, x)),
        z: Math.max(garden.z - garden.hz + 2.5, Math.min(garden.z + garden.hz - 2.5, z)),
      });
      await teleport(page, { x: garden.x - 3, y: garden.top + 1.2, z: garden.z + 3.2 });
      const hearts = () => page.evaluate(() => window.__KINEMA__.getHealth().current);
      const full = await hearts();
      let phase = "bait";
      let flat = 0;
      let hurtAt = -1;
      const stalled = [];
      const stomps = [];
      const log = [];
      await record(page, "chase", 330, async (f) => {
        const everyone = await creatures(page);
        const squashed = everyone.filter((c) => c.mode === "squashed").length;
        if (squashed > flat) stomps.push(f);
        flat = squashed;
        if (hurtAt < 0 && (await hearts()) < full) hurtAt = f;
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
          // After a stomp the hero runs straight on at the next chomper: never standing about.
          cmd.to = near
            ? { x: near.position.x, z: near.position.z }
            : inMeadow(garden.x + (hero.x > garden.x ? -1 : 1) * garden.hx, garden.z);
          cmd.sprint = false;
          // A running jump. It comes down about 0.75 s later, so take off that far out: the
          // hero covers 5.2 m/s of the gap and a charging chomper another 3.6.
          const takeOff = near && near.mode === "chase" ? 6.2 : 3.8;
          cmd.jump = Boolean(near && near.d < takeOff && hero.grounded);
          if (!hero.grounded && hero.vy > 2) phase = "air";
        } else {
          if (near) cmd.to = { x: near.position.x, z: near.position.z };
          cmd.jump = hero.vy > 0;
          // Landed, on it or beside it: line up on the next one.
          if (hero.grounded) phase = "turn";
        }
        const after = await frame(page, cmd);
        if (after.grounded && Math.hypot(after.vx, after.vz) < 1.2) stalled.push(f);
        if (f % 10 === 0) log.push(`${f}:${phase} ${near ? near.mode : "-"} d${near ? near.d.toFixed(1) : "-"}`);
        // No stomp, or hurt too soon after it: this take cannot be cut, so stop paying for it.
        const stomp = stomps[0] ?? -1;
        if ((stomp < 0 && (f > 150 || hurtAt >= 0)) || (stomp >= 0 && hurtAt >= 0 && hurtAt < stomp + 92)) return "stop";
        return stomp >= 0 && f > stomp + 100 ? "stop" : undefined;
      });
      await page.context().close();
      const stomp = stomps[0] ?? -1;
      const stalledInClip = stalled.filter((f) => f >= stomp - LEAD_IN && f < stomp + 92).length;
      const clean = stomp >= LEAD_IN && stalledInClip <= 6 && (hurtAt < 0 || hurtAt >= stomp + 92);
      console.log(
        `chase take ${take}: stomps at ${stomps.join(", ") || "-"}, hurt at ${hurtAt}, stalled for ${stalledInClip} frames of the clip${clean ? "" : " (rolling again)"}`,
      );
      if (clean) {
        console.log(log.join(" | "));
        return;
      }
    }
    throw new Error("chase: no clean take in ten tries");
  },

  /** Tear down the corridor in the buggy. */
  /**
   * The buggy: boost away, throw it sideways on the handbrake, power out, then stand on the
   * brakes. The chase camera is the game's own; the skids leave rubber and smoke.
   */
  async buggy(browser) {
    const page = await openGame(browser, "/?spawn=vehicles", { zoom: 1.45 });
    await teleport(page, { x: 8.6, y: 1, z: 11.2 });
    await page.waitForTimeout(400);
    await page.evaluate(() => window.__KINEMA__.enterVehicle("car-1"));
    await page.waitForTimeout(900);
    const log = [];
    await record(
      page,
      "buggy",
      215,
      async (f) => {
        let drive = { forward: true, moveY: 1, sprint: f > 20 };
        if (f >= 62 && f < 100) drive = { forward: true, moveY: 1, crouch: true, left: true, moveX: -1 };
        else if (f >= 100 && f < 128) drive = { forward: true, moveY: 1, sprint: true, right: f < 112, moveX: f < 112 ? 0.6 : 0 };
        else if (f >= 128 && f < 172) drive = { backward: true, moveY: -1 };
        else if (f >= 172) drive = {};
        if (f < 6) drive = {};
        await frame(page, { vehicle: drive });
        if (f % 15 === 0) {
          const v = await page.evaluate(() => window.__KINEMA__.getVehicleState("car-1"));
          log.push(`${f}:${v.active} ${v.position.x.toFixed(1)},${v.position.y.toFixed(1)},${v.position.z.toFixed(1)}`);
        }
        return undefined;
      },
      { focus: [0.5, 0.62] },
    );
    console.log(log.join(" | "));
    await page.context().close();
  },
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
   * The throw bay: walk up to the shelf, pick a ball up, turn and throw it into the stack of
   * targets, then do it once more. Pick-ups and throws are single presses.
   */
  async throw(browser) {
    // Framed below the stall's own sign, which would sit under the film's callout.
    const page = await openGame(browser, "/?spawn=throw", { zoom: 1.6 });
    const things = await page.evaluate(() =>
      window.__KINEMA__.listInteractables().filter((item) => String(item.id).startsWith("throw")),
    );
    const picks = [things[4], things[3]].map((item) => item.position);
    // The can pyramid at the end of the right-hand lane, and the height of its middle.
    const target = { x: 5, y: 0.5, z: picks[0].z - 4.48 };
    await teleport(page, { x: picks[0].x + 0.5, y: 1, z: picks[0].z + 2.4 });
    let round = 0;
    let phase = "approach";
    let since = 0;
    let yaw = 0.62;
    let pitch = 0.3;
    const log = [];
    await record(
      page,
      "throw",
      320,
      async (f) => {
        const hero = await page.evaluate(() => window.__T.state());
        const pick = picks[round];
        // A throw goes where the camera looks: come round behind the hero and line up on the stack.
        const aimYaw = Math.atan2(hero.x - target.x, hero.z - target.z);
        const aimPitch = Math.atan2(hero.y + 1.6 - target.y, Math.hypot(hero.x - target.x, hero.z - target.z));
        const carrying = phase === "aim" || phase === "watch";
        yaw += ((carrying ? aimYaw : 0.5) - yaw) * (carrying ? 0.16 : 0.05);
        pitch += ((carrying ? aimPitch : 0.3) - pitch) * 0.16;
        const cmd = { look: [pitch, yaw] };
        since += 1;
        let step;
        if (phase === "approach") {
          // The shelf's console stops the hero about 1.8 m short of the things on it.
          cmd.to = { x: pick.x, z: pick.z + 1.8 };
          cmd.power = 0.7;
          if (Math.hypot(hero.x - pick.x, hero.z - (pick.z + 1.8)) < 0.3 && f > 6) [phase, since] = ["grab", 0];
        } else if (phase === "grab") {
          // Face the shelf, then one press picks the thing up.
          cmd.to = { x: pick.x, z: pick.z };
          cmd.power = 0.12;
          // The same key throws while carrying, and a held press lasts as long as the frame does:
          // step a single physics tick so this is one press.
          cmd.interact = since === 4;
          if (since === 4) step = 17;
          if (hero.mode === "carry") [phase, since] = ["aim", 0];
          else if (since > 30) since = 0;
        } else if (phase === "aim") {
          // Hold still until the camera has settled on the stack, then throw.
          cmd.primary = since === 30;
          if (since === 30) step = 17;
          if (hero.mode !== "carry" && since > 30) [phase, since] = ["watch", 0];
        } else if (phase === "watch") {
          // The flight and the hit play at half speed.
          if (since < 50) step = 17;
          if (since > 66) {
            round += 1;
            [phase, since] = [round < picks.length ? "approach" : "done", 0];
          }
        } else if (since > 30) {
          return "stop";
        }
        await frame(page, cmd);
        if (f % 10 === 0) log.push(`${f}:${phase} ${hero.mode} ${hero.x.toFixed(1)},${hero.z.toFixed(1)}`);
        return step;
      },
      { focus: [0.5, 0.685] },
    );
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
        // Hold F at the beacon.
        if (lit < 0) {
          lit = f;
          await page.evaluate(() => window.__KINEMA__.simulateHoldInteract(240));
        }
        // The camera is left alone from here: the game swings it round for the victory dance itself.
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
