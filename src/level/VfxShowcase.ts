import { paint, paintByFace, paintedMesh } from "@level/style/paint";
import { createPlinthGeometry } from "@level/style/sandboxKit";
import { createStarGeometry } from "@level/style/starGeometry";
import { TOY_PALETTE } from "@level/style/toyStyle";
import * as THREE from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";

/**
 * The effects station: five toys that each put on a small show, built from the same painted
 * parts and palette as the rest of the level.
 *
 *   bubble machine (x -15)   campfire (x -5)   confetti popper (x 0, behind)
 *   rain cloud on a rainbow (x 5)   star hoop (x 15)
 *
 * Every particle is an instance posed on the CPU from the clock alone, so the show is the same
 * on WebGPU and WebGL, costs a handful of draw calls, and needs no shader of its own.
 */

export interface VfxShowcaseResult {
  objects: THREE.Object3D[];
  /** Upright cylinders to keep the hero out of the props, in world space. */
  solids: ReadonlyArray<{ center: THREE.Vector3; radius: number; halfHeight: number }>;
  update: (dt: number) => void;
}

/** Sign text, in the order the effects stand along the bay. */
export const VFX_EFFECT_NAMES = ["Bubbles", "Campfire", "Confetti", "Rain Cloud", "Star Hoop"] as const;

interface Effect {
  readonly root: THREE.Object3D;
  readonly update: (time: number) => void;
  readonly solid?: { radius: number; halfHeight: number };
}

const TAU = Math.PI * 2;
const _pose = new THREE.Object3D();

/** A repeatable stream of numbers in [0, 1): the same show every visit. */
function createRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

const smooth = (edge0: number, edge1: number, x: number): number => THREE.MathUtils.smoothstep(x, edge0, edge1);

/** Instances that start hidden; the effect poses the ones in play each frame. */
function createSwarm(
  geometry: THREE.BufferGeometry,
  material: THREE.Material,
  count: number,
  name: string,
): THREE.InstancedMesh {
  const swarm = new THREE.InstancedMesh(geometry, material, count);
  swarm.name = name;
  swarm.frustumCulled = false;
  swarm.castShadow = false;
  swarm.receiveShadow = false;
  _pose.position.set(0, 0, 0);
  _pose.rotation.set(0, 0, 0);
  _pose.scale.setScalar(0);
  _pose.updateMatrix();
  for (let i = 0; i < count; i++) swarm.setMatrixAt(i, _pose.matrix);
  return swarm;
}

function place(swarm: THREE.InstancedMesh, i: number, x: number, y: number, z: number, scale: number): void {
  _pose.position.set(x, y, z);
  _pose.scale.setScalar(Math.max(0, scale));
  _pose.updateMatrix();
  swarm.setMatrixAt(i, _pose.matrix);
}

/** A little face on a prop's front: two eyes and rosy cheeks. */
function createFace(y: number, z: number, spread: number): THREE.BufferGeometry[] {
  return [-1, 1].flatMap((side) => [
    paint(new THREE.SphereGeometry(0.07, 12, 8).translate(side * spread, y, z), TOY_PALETTE.charcoal),
    paint(
      new THREE.SphereGeometry(0.075, 12, 8).scale(1, 0.6, 0.4).translate(side * spread * 1.75, y - 0.13, z - 0.02),
      TOY_PALETTE.bubblegum,
    ),
  ]);
}

function createBubbleMachine(): Effect {
  const root = new THREE.Group();
  root.name = "VFX_BubbleMachine";
  const mouthY = 1.62;
  root.add(
    paintedMesh(
      [
        ...createPlinthGeometry(0.95, 0.2, TOY_PALETTE.sky),
        paint(new RoundedBoxGeometry(1.15, 0.82, 0.95, 4, 0.18).translate(0, 0.72, 0), TOY_PALETTE.bubblegum),
        paint(new THREE.CylinderGeometry(0.46, 0.2, 0.5, 24).translate(0, 1.36, 0), TOY_PALETTE.sunny),
        paint(new THREE.CylinderGeometry(0.38, 0.38, 0.02, 24).translate(0, mouthY - 0.005, 0), TOY_PALETTE.charcoal),
        paint(
          new THREE.TorusGeometry(0.44, 0.05, 8, 28).rotateX(Math.PI / 2).translate(0, mouthY - 0.01, 0),
          TOY_PALETTE.white,
        ),
        // A crank on the side.
        paint(
          new THREE.CylinderGeometry(0.04, 0.04, 0.3, 10).rotateZ(Math.PI / 2).translate(0.7, 0.72, 0),
          TOY_PALETTE.white,
        ),
        paint(new THREE.SphereGeometry(0.11, 14, 10).translate(0.86, 0.72, 0), TOY_PALETTE.sunny),
        ...createFace(0.82, 0.48, 0.2),
      ],
      "VFX_BubbleMachineBody",
    ),
  );

  const count = 28;
  const film = new THREE.MeshPhysicalMaterial({
    color: 0xcdf6ff,
    roughness: 0.04,
    transparent: true,
    opacity: 0.55,
    iridescence: 1,
    iridescenceIOR: 1.35,
    // A little light of their own, or a clear bubble is lost against the sky.
    emissive: TOY_PALETTE.aqua,
    emissiveIntensity: 0.3,
    depthWrite: false,
  });
  const bubbles = createSwarm(new THREE.SphereGeometry(1, 18, 12), film, count, "VFX_Bubbles");
  root.add(bubbles);
  const random = createRandom(11);
  const seeds = Array.from({ length: count }, () => ({
    offset: random() * 6,
    life: 4 + random() * 2.2,
    size: 0.09 + random() * 0.17,
    rise: 2.6 + random() * 1.4,
    driftX: (random() - 0.5) * 2.4,
    driftZ: (random() - 0.5) * 1.6,
    sway: random() * TAU,
  }));

  return {
    root,
    solid: { radius: 0.8, halfHeight: 0.8 },
    update(time) {
      seeds.forEach((seed, i) => {
        const t = ((time + seed.offset) % seed.life) / seed.life;
        // Swell out of the mouth, wobble upward, then pop: a quick stretch and gone.
        const pop = t > 0.95 ? 1 + ((t - 0.95) / 0.05) * 0.5 : 1;
        const size = t > 0.99 ? 0 : seed.size * smooth(0, 0.12, t) * pop;
        place(
          bubbles,
          i,
          seed.driftX * t + Math.sin(time * 1.4 + seed.sway) * 0.16 * t,
          mouthY + 0.05 + seed.rise * t,
          seed.driftZ * t + Math.cos(time * 1.1 + seed.sway) * 0.16 * t,
          size,
        );
      });
      bubbles.instanceMatrix.needsUpdate = true;
    },
  };
}

function createCampfire(): Effect {
  const root = new THREE.Group();
  root.name = "VFX_FireGroup";
  const stoneColors = [TOY_PALETTE.white, TOY_PALETTE.rock, TOY_PALETTE.lilac];
  const parts: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 9; i++) {
    const angle = (i / 9) * TAU;
    parts.push(
      paint(
        new THREE.SphereGeometry(0.19, 12, 8)
          .scale(1, 0.7, 1)
          .translate(Math.cos(angle) * 0.82, 0.1, Math.sin(angle) * 0.82),
        stoneColors[i % 3],
      ),
    );
  }
  // Four logs leaning in on each other, pale at the cut ends.
  for (let i = 0; i < 4; i++) {
    const angle = (i / 4) * TAU + 0.4;
    const log = new THREE.CylinderGeometry(0.11, 0.12, 1.05, 12);
    const painted = paintByFace(log, (center) => (Math.abs(center.y) > 0.5 ? 0xf6d7a6 : 0xc98a4b));
    parts.push(
      painted
        .rotateZ(0.95)
        .rotateY(-angle)
        .translate(Math.cos(angle) * 0.3, 0.36, Math.sin(angle) * 0.3),
    );
  }
  root.add(paintedMesh(parts, "VFX_FireLogs"));

  // Three flames, one inside the next: a teardrop turned on a lathe. The outer two are drawn as
  // their far walls only, so each shows as a band of colour around the one inside it.
  const profile = [
    [0, 0],
    [0.3, 0.08],
    [0.4, 0.34],
    [0.3, 0.7],
    [0.13, 1.08],
    [0, 1.36],
  ].map(([x, y]) => new THREE.Vector2(x, y));
  const flameGeometry = new THREE.LatheGeometry(profile, 20);
  const flames = [
    { color: TOY_PALETTE.coral, size: 1.25, name: "VFX_FireOuter" },
    { color: TOY_PALETTE.tangerine, size: 0.92, name: "VFX_FireMiddle" },
    { color: TOY_PALETTE.lemon, size: 0.58, name: "VFX_FireCore" },
  ].map((flame, i) => {
    const made = new THREE.Mesh(
      flameGeometry,
      new THREE.MeshBasicMaterial({ color: flame.color, side: i < 2 ? THREE.BackSide : THREE.FrontSide }),
    );
    made.name = flame.name;
    made.position.y = 0.22 + i * 0.02;
    root.add(made);
    return { mesh: made, size: flame.size };
  });

  const emberCount = 12;
  const embers = createSwarm(
    new THREE.OctahedronGeometry(1, 0),
    new THREE.MeshBasicMaterial({ color: TOY_PALETTE.sunny }),
    emberCount,
    "VFX_FireEmbers",
  );
  const puffCount = 5;
  const puffs = createSwarm(
    new THREE.SphereGeometry(1, 14, 10),
    new THREE.MeshStandardMaterial({ color: TOY_PALETTE.cream, roughness: 1 }),
    puffCount,
    "VFX_FirePuffs",
  );
  root.add(embers, puffs);
  const random = createRandom(23);
  const emberSeeds = Array.from({ length: emberCount }, () => ({
    offset: random() * 3,
    life: 1.6 + random() * 1.2,
    angle: random() * TAU,
    reach: 0.15 + random() * 0.5,
  }));

  const light = new THREE.PointLight(0xff8a3d, 6, 9, 2);
  light.name = "VFX_FireLight";
  light.position.y = 1.1;
  light.castShadow = false;
  root.add(light);

  return {
    root,
    solid: { radius: 0.9, halfHeight: 0.14 },
    update(time) {
      flames.forEach(({ mesh, size }, i) => {
        const lick = Math.sin(time * (7 + i * 2.3) + i * 1.7);
        const lean = Math.sin(time * (3.1 + i) + i);
        mesh.scale.set(size * (1 - lick * 0.07), size * (1 + lick * 0.13), size * (1 - lick * 0.07));
        mesh.rotation.set(lean * 0.06, time * (1.2 + i * 0.5), lean * 0.08);
      });
      emberSeeds.forEach((seed, i) => {
        const t = ((time + seed.offset) % seed.life) / seed.life;
        const swirl = seed.angle + t * 2.4;
        place(
          embers,
          i,
          Math.cos(swirl) * seed.reach * (0.4 + t),
          0.9 + t * 2.1,
          Math.sin(swirl) * seed.reach * (0.4 + t),
          0.055 * (1 - t) * smooth(0, 0.1, t),
        );
      });
      for (let i = 0; i < puffCount; i++) {
        const t = (time * 0.32 + i / puffCount) % 1;
        // Round puffs of white smoke: they swell as they rise and are gone under the coin above.
        const size = 0.3 * smooth(0, 0.3, t) * (1 - smooth(0.6, 1, t));
        place(puffs, i, Math.sin(i * 2.4 + t * 3) * 0.3, 1.7 + t * 1.5, Math.cos(i * 1.9 + t * 2) * 0.3, size);
      }
      embers.instanceMatrix.needsUpdate = true;
      puffs.instanceMatrix.needsUpdate = true;
      light.intensity = 6 + Math.sin(time * 11) * 0.9 + Math.sin(time * 4.3) * 0.7;
    },
  };
}

function createConfettiPopper(): Effect {
  const root = new THREE.Group();
  root.name = "VFX_ConfettiPopper";
  const mouthY = 1.22;
  const cone = new THREE.Group();
  cone.position.y = 0.2;
  const stripes = paintByFace(new THREE.CylinderGeometry(0.46, 0.1, 1, 24, 6).translate(0, 0.5, 0), (center) =>
    Math.floor(((Math.atan2(center.z, center.x) + Math.PI) / TAU) * 8 + center.y * 2.5) % 2
      ? TOY_PALETTE.white
      : TOY_PALETTE.coral,
  );
  cone.add(
    paintedMesh(
      [
        stripes,
        paint(new THREE.CylinderGeometry(0.4, 0.4, 0.02, 24).translate(0, 1.005, 0), TOY_PALETTE.charcoal),
        paint(new THREE.TorusGeometry(0.46, 0.05, 8, 28).rotateX(Math.PI / 2).translate(0, 1, 0), TOY_PALETTE.sunny),
      ],
      "VFX_ConfettiCone",
    ),
  );
  root.add(paintedMesh(createPlinthGeometry(0.7, 0.2, TOY_PALETTE.grape), "VFX_ConfettiStand"), cone);

  const count = 90;
  const confetti = createSwarm(
    new THREE.PlaneGeometry(0.11, 0.17),
    new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide }),
    count,
    "VFX_Confetti",
  );
  const colors = [TOY_PALETTE.coral, TOY_PALETTE.sunny, TOY_PALETTE.sky, TOY_PALETTE.mint, TOY_PALETTE.bubblegum];
  const tint = new THREE.Color();
  for (let i = 0; i < count; i++) confetti.setColorAt(i, tint.set(colors[i % colors.length]));
  root.add(confetti);
  const random = createRandom(37);
  const seeds = Array.from({ length: count }, () => ({
    angle: random() * TAU,
    spread: 0.5 + random() * 2.3,
    launch: 6 + random() * 3.2,
    spinX: 3 + random() * 6,
    spinZ: 2 + random() * 5,
    phase: random() * TAU,
  }));

  /** Seconds between pops, the wind-up before one, and how fast a launched piece slows. */
  const period = 3.6;
  const windUp = 0.5;
  const drag = 2.2;
  const fall = 1.5;

  return {
    root,
    solid: { radius: 0.65, halfHeight: 0.6 },
    update(time) {
      const t = time % period;
      // The cone swells before the pop and kicks down as it fires.
      const swell = t > period - windUp ? (t - (period - windUp)) / windUp : 0;
      const kick = Math.exp(-t * 9);
      cone.scale.set(1 + swell * 0.12 - kick * 0.1, 1 - swell * 0.08 + kick * 0.22, 1 + swell * 0.12 - kick * 0.1);

      const coast = (1 - Math.exp(-drag * t)) / drag;
      const fade = 1 - smooth(period - windUp - 0.5, period - windUp, t);
      seeds.forEach((seed, i) => {
        const height = mouthY + seed.launch * coast - fall * t;
        const landed = height <= 0.03;
        const flutter = landed ? 0 : Math.sin(t * 5 + seed.phase) * 0.12;
        _pose.position.set(
          Math.cos(seed.angle) * seed.spread * coast + flutter,
          Math.max(0.03, height),
          Math.sin(seed.angle) * seed.spread * coast + flutter,
        );
        // A piece that has landed lies flat where it fell.
        if (landed) _pose.rotation.set(Math.PI / 2, 0, seed.phase);
        else _pose.rotation.set(seed.spinX * t + seed.phase, seed.phase, seed.spinZ * t);
        _pose.scale.setScalar(fade);
        _pose.updateMatrix();
        confetti.setMatrixAt(i, _pose.matrix);
      });
      _pose.rotation.set(0, 0, 0);
      confetti.instanceMatrix.needsUpdate = true;
    },
  };
}

function createRainCloud(): Effect {
  const root = new THREE.Group();
  root.name = "VFX_RainCloud";
  const cloudY = 4.25;
  const cloudBottom = cloudY - 0.75;

  // The rainbow the cloud rides on: an arch to walk under.
  const bands = [TOY_PALETTE.coral, TOY_PALETTE.sunny, TOY_PALETTE.mint, TOY_PALETTE.sky, TOY_PALETTE.grape];
  const rainbow = paintedMesh(
    bands.map((color, i) => paint(new THREE.TorusGeometry(3.3 - i * 0.17, 0.085, 10, 56, Math.PI), color)),
    "VFX_Rainbow",
  );
  rainbow.position.z = -1.1;
  root.add(rainbow);

  const cloud = new THREE.Group();
  cloud.position.y = cloudY;
  const puffs: Array<[number, number, number, number]> = [
    [0, 0, 0, 0.86],
    [-0.85, -0.12, 0.05, 0.62],
    [0.85, -0.14, 0, 0.66],
    [-0.38, 0.4, -0.1, 0.6],
    [0.42, 0.42, 0, 0.62],
    [0, -0.18, 0.3, 0.62],
  ];
  cloud.add(
    paintedMesh(
      [
        ...puffs.map(([x, y, z, radius]) =>
          paint(new THREE.SphereGeometry(radius, 22, 16).translate(x, y, z), TOY_PALETTE.white),
        ),
        ...createFace(-0.12, 0.9, 0.22),
      ],
      "VFX_RainCloudBody",
    ),
  );
  root.add(cloud);

  const dropCount = 44;
  const drops = createSwarm(
    new THREE.CapsuleGeometry(0.022, 0.15, 3, 6),
    new THREE.MeshBasicMaterial({ color: TOY_PALETTE.sky }),
    dropCount,
    "VFX_RainDrops",
  );
  const rippleCount = 8;
  const ripples = createSwarm(
    new THREE.RingGeometry(0.86, 1, 20).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ color: TOY_PALETTE.white }),
    rippleCount,
    "VFX_RainRipples",
  );
  root.add(drops, ripples);
  const random = createRandom(53);
  const scatter = () => {
    const angle = random() * TAU;
    const reach = Math.sqrt(random());
    return { x: Math.cos(angle) * reach * 1.25, z: Math.sin(angle) * reach * 0.6, offset: random() };
  };
  const dropSeeds = Array.from({ length: dropCount }, scatter);
  const rippleSeeds = Array.from({ length: rippleCount }, scatter);

  // A toy bolt that jumps out from under the cloud every few seconds.
  const zigzag = new THREE.Shape(
    [
      [0.2, 0.62],
      [-0.26, -0.06],
      [-0.02, -0.06],
      [-0.2, -0.62],
      [0.3, 0.12],
      [0.06, 0.12],
      [0.36, 0.62],
    ].map(([x, y]) => new THREE.Vector2(x, y)),
  );
  const bolt = new THREE.Mesh(
    new THREE.ExtrudeGeometry(zigzag, { depth: 0.1, bevelEnabled: true, bevelSize: 0.02, bevelThickness: 0.02 }),
    new THREE.MeshStandardMaterial({
      color: TOY_PALETTE.sunny,
      roughness: 0.4,
      emissive: TOY_PALETTE.tangerine,
      emissiveIntensity: 0.6,
    }),
  );
  bolt.name = "VFX_LightningBolt1";
  bolt.position.set(1.05, cloudBottom - 0.55, 0.3);
  const flash = new THREE.PointLight(0xfff2a8, 0, 12, 2);
  flash.name = "VFX_LightningFlashLight";
  flash.position.set(1.05, cloudBottom - 0.4, 0.6);
  flash.castShadow = false;
  root.add(bolt, flash);

  const strikeEvery = 3.8;
  const fallHeight = cloudBottom - 0.05;

  return {
    root,
    update(time) {
      const sinceStrike = time % strikeEvery;
      // The bolt springs out, holds, and snaps back; the cloud flinches with it.
      const out = smooth(0, 0.08, sinceStrike) * (1 - smooth(0.42, 0.5, sinceStrike));
      const spring = 1 + Math.exp(-sinceStrike * 14) * 0.35;
      bolt.scale.setScalar(out * spring);
      flash.intensity = 14 * Math.exp(-sinceStrike * 16);
      const flinch = Math.exp(-sinceStrike * 7) * 0.08;
      cloud.position.y = cloudY + Math.sin(time * 0.9) * 0.07;
      cloud.scale.set(1 + flinch, 1 - flinch, 1 + flinch);

      dropSeeds.forEach((seed, i) => {
        const travelled = (time * 0.9 + seed.offset) % 1;
        place(drops, i, seed.x, cloudBottom - travelled * fallHeight, seed.z, 1);
      });
      rippleSeeds.forEach((seed, i) => {
        const t = (time * 1.2 + seed.offset) % 1;
        place(ripples, i, seed.x, 0.03, seed.z, 0.3 * t * (1 - smooth(0.75, 1, t)));
      });
      drops.instanceMatrix.needsUpdate = true;
      ripples.instanceMatrix.needsUpdate = true;
    },
  };
}

function createStarHoop(): Effect {
  const root = new THREE.Group();
  root.name = "VFX_StarHoop";
  const hoopRadius = 1.5;
  const centerY = 1.95;
  const stripes = paintByFace(new THREE.TorusGeometry(hoopRadius, 0.13, 14, 72), (center) =>
    Math.floor(((Math.atan2(center.y, center.x) + Math.PI) / TAU) * 18) % 2 ? TOY_PALETTE.white : TOY_PALETTE.teal,
  ).translate(0, centerY, 0);
  root.add(
    paintedMesh(
      [
        stripes,
        ...createPlinthGeometry(0.55, 0.16, TOY_PALETTE.sunny),
        paint(
          new THREE.CylinderGeometry(0.08, 0.1, centerY - hoopRadius - 0.1, 12).translate(
            0,
            (centerY - hoopRadius + 0.1) / 2,
            0,
          ),
          TOY_PALETTE.white,
        ),
      ],
      "VFX_StarHoopFrame",
    ),
  );

  const starCount = 8;
  const stars = createSwarm(
    createStarGeometry(1, 0.34),
    new THREE.MeshStandardMaterial({
      color: 0xffc233,
      roughness: 0.35,
      emissive: 0xff9a00,
      emissiveIntensity: 0.7,
    }),
    starCount,
    "VFX_HoopStars",
  );
  const twinkleCount = 12;
  // A four-pointed glint: two thin diamonds crossed.
  const glint = new THREE.OctahedronGeometry(1, 0).scale(1, 0.16, 0.16);
  const twinkles = createSwarm(
    glint,
    new THREE.MeshBasicMaterial({ color: 0xffffff }),
    twinkleCount * 2,
    "VFX_HoopTwinkles",
  );
  root.add(stars, twinkles);
  const random = createRandom(71);
  const twinkleSeeds = Array.from({ length: twinkleCount }, () => {
    const angle = random() * TAU;
    const reach = hoopRadius * (0.35 + random() * 0.5);
    return { x: Math.cos(angle) * reach, y: Math.sin(angle) * reach, offset: random(), rate: 0.5 + random() * 0.6 };
  });

  return {
    root,
    solid: { radius: 0.4, halfHeight: 0.2 },
    update(time) {
      // The stars wind around the hoop's tube as they travel along it.
      for (let i = 0; i < starCount; i++) {
        const along = time * 0.8 + (i / starCount) * TAU;
        const around = time * 2.6 + i * 1.3;
        const reach = hoopRadius + Math.cos(around) * 0.36;
        _pose.position.set(Math.cos(along) * reach, centerY + Math.sin(along) * reach, Math.sin(around) * 0.36);
        _pose.rotation.set(0, 0, time * 2 + i);
        _pose.scale.setScalar(0.17 + Math.sin(time * 4 + i * 2) * 0.03);
        _pose.updateMatrix();
        stars.setMatrixAt(i, _pose.matrix);
      }
      twinkleSeeds.forEach((seed, i) => {
        const t = (time * seed.rate + seed.offset) % 1;
        const size = 0.22 * Math.sin(Math.PI * smooth(0, 0.5, t)) ** 2;
        for (const turn of [0, 1]) {
          _pose.position.set(seed.x, centerY + seed.y, 0);
          _pose.rotation.set(0, 0, turn * (Math.PI / 2) + time * 0.6);
          _pose.scale.setScalar(size);
          _pose.updateMatrix();
          twinkles.setMatrixAt(i * 2 + turn, _pose.matrix);
        }
      });
      _pose.rotation.set(0, 0, 0);
      stars.instanceMatrix.needsUpdate = true;
      twinkles.instanceMatrix.needsUpdate = true;
    },
  };
}

/** Build the station's five effects around `base`, the middle of the bay floor. */
export function createVfxShowcase(base: THREE.Vector3): VfxShowcaseResult {
  const layout: Array<[Effect, number, number]> = [
    [createBubbleMachine(), -15, 0],
    [createCampfire(), -5, 0],
    [createConfettiPopper(), 0, -3.4],
    [createRainCloud(), 5, 0],
    [createStarHoop(), 15, 0],
  ];
  const solids: Array<{ center: THREE.Vector3; radius: number; halfHeight: number }> = [];
  for (const [effect, x, z] of layout) {
    effect.root.position.set(base.x + x, base.y, base.z + z);
    effect.update(0);
    if (effect.solid) {
      solids.push({
        center: new THREE.Vector3(base.x + x, base.y + effect.solid.halfHeight, base.z + z),
        radius: effect.solid.radius,
        halfHeight: effect.solid.halfHeight,
      });
    }
  }

  let time = 0;
  return {
    objects: layout.map(([effect]) => effect.root),
    solids,
    update(dt) {
      time += dt;
      for (const [effect] of layout) effect.update(time);
    },
  };
}
