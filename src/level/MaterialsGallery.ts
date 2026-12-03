import { paint, paintedMesh } from "@level/style/paint";
import { createBuntingGeometry, createStripedPoleGeometry } from "@level/style/sandboxKit";
import { createStarGeometry } from "@level/style/starGeometry";
import { TOY_PALETTE } from "@level/style/toyStyle";
import * as THREE from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

/**
 * The materials station: ten toys on turntables, one per finish the renderer can do. Each is a
 * thing from the toy box in the world's own palette (a gummy cube, a marble, a disco ball), so
 * the station shows what the materials are for and still belongs to the level around it.
 */

/** Height of an exhibit's centre above the bay floor, and the radius its collider keeps clear. */
export const EXHIBIT_HEIGHT = 1.15;
export const EXHIBIT_RADIUS = 0.78;

const TURN_SPEED = 0.45;
const BOB_HEIGHT = 0.05;
const BOB_SPEED = 1.3;

export interface GlowingMaterial {
  mat: THREE.MeshStandardMaterial;
  baseIntensity: number;
  speed: number;
}

interface Exhibit {
  /** Shown on the station sign, front row first. */
  readonly name: string;
  readonly build: (glowing: GlowingMaterial[]) => THREE.Object3D;
}

function mesh(geometry: THREE.BufferGeometry, material: THREE.Material): THREE.Mesh {
  const made = new THREE.Mesh(geometry, material);
  made.castShadow = true;
  made.receiveShadow = true;
  return made;
}

function group(...parts: THREE.Object3D[]): THREE.Group {
  const made = new THREE.Group();
  made.add(...parts);
  return made;
}

/** A gummy cube: light passes through and takes its colour. */
function createJelly(): THREE.Object3D {
  const material = new THREE.MeshPhysicalMaterial({
    color: TOY_PALETTE.coral,
    roughness: 0.16,
    transmission: 0.7,
    thickness: 0.5,
    ior: 1.34,
    attenuationColor: new THREE.Color(TOY_PALETTE.bubblegum),
    attenuationDistance: 3,
    clearcoat: 0.6,
    clearcoatRoughness: 0.2,
    // Gummy sweets glow a little from within; without it the far side reads as a dark red.
    emissive: TOY_PALETTE.coral,
    emissiveIntensity: 0.22,
  });
  const cube = mesh(new RoundedBoxGeometry(1.2, 1.2, 1.2, 6, 0.3), material);
  cube.rotation.set(0.5, 0, 0.42);
  return cube;
}

/** A glass marble with a twist of colour inside. */
function createMarble(): THREE.Object3D {
  const glass = new THREE.MeshPhysicalMaterial({
    color: 0xeaf9ff,
    roughness: 0.03,
    transmission: 1,
    thickness: 0.5,
    ior: 1.5,
  });
  const twist = mergeGeometries(
    [TOY_PALETTE.bubblegum, TOY_PALETTE.sunny, TOY_PALETTE.sky].map((color, i) =>
      paint(new THREE.TorusKnotGeometry(0.3, 0.075, 72, 8, 1, 3).rotateY((i * Math.PI * 2) / 3), color),
    ),
  );
  const core = mesh(
    twist,
    new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.3,
      emissive: 0xffffff,
      emissiveIntensity: 0.12,
    }),
  );
  core.castShadow = false;
  return group(core, mesh(new THREE.SphereGeometry(0.78, 40, 28), glass));
}

/** A disco ball: flat mirror tiles that throw the sky back. */
function createChrome(): THREE.Object3D {
  const material = new THREE.MeshStandardMaterial({
    color: 0xf2f6ff,
    roughness: 0.05,
    metalness: 1,
    flatShading: true,
  });
  return mesh(new THREE.IcosahedronGeometry(0.78, 3), material);
}

/** A gold star: polished metal with a warm tint. */
function createGold(): THREE.Object3D {
  const material = new THREE.MeshStandardMaterial({
    color: 0xffc233,
    roughness: 0.28,
    metalness: 0.9,
    // A little light of its own keeps the faces turned from the sky gold, not olive.
    emissive: 0xff9a00,
    emissiveIntensity: 0.28,
  });
  return mesh(createStarGeometry(0.78, 0.34), material);
}

/** A neon ring that breathes. */
function createNeon(glowing: GlowingMaterial[]): THREE.Object3D {
  const material = new THREE.MeshStandardMaterial({
    color: TOY_PALETTE.aqua,
    roughness: 0.4,
    emissive: TOY_PALETTE.aqua,
    emissiveIntensity: 1.6,
  });
  glowing.push({ mat: material, baseIntensity: 1.6, speed: 2.2 });
  const ring = mesh(new THREE.TorusGeometry(0.58, 0.13, 20, 56), material);
  ring.castShadow = false;
  const heart = new THREE.MeshStandardMaterial({
    color: TOY_PALETTE.bubblegum,
    roughness: 0.4,
    emissive: TOY_PALETTE.bubblegum,
    emissiveIntensity: 1.3,
  });
  glowing.push({ mat: heart, baseIntensity: 1.3, speed: 2.2 });
  const star = mesh(createStarGeometry(0.3, 0.12), heart);
  star.castShadow = false;
  return group(ring, star);
}

/** A playground ball: soft rubber that takes no shine at all. */
function createRubber(): THREE.Object3D {
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.96, metalness: 0 });
  const ball = paint(new THREE.SphereGeometry(0.76, 36, 24), TOY_PALETTE.mint);
  const seam = paint(new THREE.TorusGeometry(0.76, 0.035, 8, 48), TOY_PALETTE.white);
  const made = mesh(mergeGeometries([ball, seam, seam.clone().rotateX(Math.PI / 2)]), material);
  made.rotation.set(0.4, 0, 0.3);
  return made;
}

/** A building brick: the glossy plastic the rest of the world is moulded from. */
function createPlastic(): THREE.Object3D {
  const material = new THREE.MeshStandardMaterial({ color: TOY_PALETTE.sky, roughness: 0.26, metalness: 0 });
  const parts: THREE.BufferGeometry[] = [new RoundedBoxGeometry(1.3, 0.8, 1.3, 4, 0.08).translate(0, -0.1, 0)];
  for (const x of [-0.33, 0.33]) {
    for (const z of [-0.33, 0.33]) {
      parts.push(new THREE.CylinderGeometry(0.2, 0.2, 0.22, 20).translate(x, 0.4, z));
    }
  }
  const made = mesh(mergeGeometries(parts.map((part) => (part.index ? part.toNonIndexed() : part))), material);
  made.rotation.set(0.28, 0, 0.12);
  return made;
}

/** A doughnut: matte dough under a glaze with a clear coat, and sprinkles. */
function createGlazed(): THREE.Object3D {
  const ringRadius = 0.5;
  const tube = 0.3;
  const dough = mesh(
    new THREE.TorusGeometry(ringRadius, tube, 20, 48).rotateX(Math.PI / 2),
    new THREE.MeshStandardMaterial({ color: 0xf2b45c, roughness: 0.85 }),
  );
  // The glaze is the tube's upper half, a little proud of the dough, with a wavy lower edge.
  const profile = Array.from({ length: 13 }, (_, i) => {
    const angle = -0.2 + (i / 12) * (Math.PI + 0.4);
    return new THREE.Vector2(ringRadius + Math.cos(angle) * (tube + 0.025), Math.sin(angle) * (tube + 0.025));
  });
  const icing = mesh(
    new THREE.LatheGeometry(profile, 48),
    new THREE.MeshPhysicalMaterial({
      color: TOY_PALETTE.bubblegum,
      roughness: 0.22,
      clearcoat: 1,
      clearcoatRoughness: 0.06,
      side: THREE.DoubleSide,
    }),
  );
  const colors = [TOY_PALETTE.white, TOY_PALETTE.sunny, TOY_PALETTE.sky, TOY_PALETTE.mint];
  const sprinkles = Array.from({ length: 22 }, (_, i) => {
    // A fixed scatter over the top of the ring (golden-angle steps, no random numbers).
    const around = i * 2.399963;
    const across = Math.PI / 2 + Math.sin(i * 1.7) * 0.75;
    const reach = ringRadius + Math.cos(across) * (tube + 0.04);
    return paint(
      new THREE.CapsuleGeometry(0.022, 0.09, 3, 6)
        .rotateZ(Math.PI / 2)
        .rotateY(i * 1.1)
        .translate(Math.cos(around) * reach, Math.sin(across) * (tube + 0.04), Math.sin(around) * reach),
      colors[i % colors.length],
    );
  });
  const scatter = mesh(
    mergeGeometries(sprinkles),
    new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.35 }),
  );
  const made = group(dough, icing, scatter);
  made.rotation.set(0.95, 0, 0.2);
  return made;
}

/** A pearl: a thin film that shifts colour as it turns. */
function createPearl(): THREE.Object3D {
  const material = new THREE.MeshPhysicalMaterial({
    color: 0xfff4fb,
    roughness: 0.16,
    metalness: 0.15,
    iridescence: 1,
    iridescenceIOR: 1.6,
    iridescenceThicknessRange: [180, 620],
    clearcoat: 1,
    clearcoatRoughness: 0.08,
  });
  return group(
    mesh(new THREE.SphereGeometry(0.62, 40, 28), material),
    mesh(new THREE.SphereGeometry(0.3, 28, 20).translate(0.62, -0.38, 0.2), material),
    mesh(new THREE.SphereGeometry(0.22, 24, 16).translate(-0.5, -0.5, -0.36), material),
  );
}

/** A magma core: a glowing heart seen through the gaps in a cracked shell. */
function createMagma(glowing: GlowingMaterial[]): THREE.Object3D {
  const heart = new THREE.MeshStandardMaterial({
    color: 0x000000,
    roughness: 0.5,
    emissive: 0xff4a00,
    emissiveIntensity: 1.7,
  });
  glowing.push({ mat: heart, baseIntensity: 1.7, speed: 1.6 });
  const core = mesh(new THREE.IcosahedronGeometry(0.66, 3), heart);
  core.castShadow = false;

  // Each plate of the shell is pulled in toward its own centre, which opens the cracks.
  const plates = new THREE.IcosahedronGeometry(0.78, 1);
  const position = plates.getAttribute("position");
  const center = new THREE.Vector3();
  const corner = new THREE.Vector3();
  for (let i = 0; i < position.count; i += 3) {
    center.set(0, 0, 0);
    for (let k = 0; k < 3; k++) center.add(corner.fromBufferAttribute(position, i + k));
    center.multiplyScalar(1 / 3);
    for (let k = 0; k < 3; k++) {
      corner.fromBufferAttribute(position, i + k).lerp(center, 0.3);
      position.setXYZ(i + k, corner.x, corner.y, corner.z);
    }
  }
  plates.computeVertexNormals();
  const shell = mesh(
    plates,
    new THREE.MeshStandardMaterial({
      color: 0x3d2c66,
      roughness: 0.7,
      flatShading: true,
      side: THREE.DoubleSide,
    }),
  );
  return group(core, shell);
}

/** Front row first, each row left to right. */
export const MATERIAL_EXHIBITS: readonly Exhibit[] = [
  { name: "Jelly", build: createJelly },
  { name: "Glass", build: createMarble },
  { name: "Chrome", build: createChrome },
  { name: "Gold", build: createGold },
  { name: "Neon", build: createNeon },
  { name: "Rubber", build: createRubber },
  { name: "Plastic", build: createPlastic },
  { name: "Glazed", build: createGlazed },
  { name: "Pearl", build: createPearl },
  { name: "Magma", build: createMagma },
];

export interface MaterialsGallery {
  /** Everything to add to the scene, in the station's own frame (origin on the bay floor). */
  readonly objects: THREE.Object3D[];
  /** Emissive materials whose glow pulses. */
  readonly glowing: GlowingMaterial[];
  /** Where each exhibit hangs, for its collider. */
  readonly exhibits: ReadonlyArray<{ name: string; position: THREE.Vector3 }>;
  /** Where each bunting pole stands, for its collider. */
  readonly poles: ReadonlyArray<{ position: THREE.Vector3; height: number; radius: number }>;
  /** Turn the exhibits on their turntables. */
  update(dt: number): void;
}

/**
 * Build the gallery. `columns` are the x of each plinth and `rows` the z of the front and back
 * row; `backZ` is where the line of bunting stands.
 */
export function createMaterialsGallery(
  columns: readonly number[],
  rows: readonly [number, number],
  backZ: number,
): MaterialsGallery {
  const glowing: GlowingMaterial[] = [];
  const objects: THREE.Object3D[] = [];
  const turning: THREE.Object3D[] = [];
  const exhibits: Array<{ name: string; position: THREE.Vector3 }> = [];

  MATERIAL_EXHIBITS.forEach((exhibit, i) => {
    const position = new THREE.Vector3(columns[i % columns.length], EXHIBIT_HEIGHT, rows[i < columns.length ? 0 : 1]);
    const toy = exhibit.build(glowing);
    // The toy keeps its own tilt inside a carrier that turns about the plinth's axis.
    const carrier = new THREE.Group();
    carrier.name = `MatSample_${exhibit.name}`;
    carrier.position.copy(position);
    carrier.rotation.y = i * 0.9;
    carrier.add(toy);
    objects.push(carrier);
    turning.push(carrier);
    exhibits.push({ name: exhibit.name, position });
  });

  // A line of bunting behind the back row, on striped poles in the station's colours.
  const poleHeight = 3.3;
  const poleRadius = 0.08;
  const span = columns[columns.length - 1] - columns[0];
  const poleXs = [0, 1, 2, 3].map((i) => columns[0] - 1.6 + ((span + 3.2) * i) / 3);
  const poleColors = [TOY_PALETTE.coral, TOY_PALETTE.sky, TOY_PALETTE.mint, TOY_PALETTE.grape];
  const dressing: THREE.BufferGeometry[] = [];
  poleXs.forEach((x, i) => {
    for (const part of createStripedPoleGeometry(poleHeight, poleRadius, poleColors[i])) {
      dressing.push(part.translate(x, 0, backZ));
    }
    if (i === 0) return;
    const width = x - poleXs[i - 1];
    for (const part of createBuntingGeometry(width, 0.75)) {
      dressing.push(part.translate(x - width / 2, poleHeight - 0.08, backZ));
    }
  });
  objects.push(paintedMesh(dressing, "MaterialsBunting"));
  const poles = poleXs.map((x) => ({
    position: new THREE.Vector3(x, poleHeight / 2, backZ),
    height: poleHeight,
    radius: poleRadius,
  }));

  let time = 0;
  return {
    objects,
    glowing,
    exhibits,
    poles,
    update(dt) {
      time += dt;
      turning.forEach((carrier, i) => {
        carrier.rotation.y += TURN_SPEED * dt;
        carrier.position.y = EXHIBIT_HEIGHT + Math.sin(time * BOB_SPEED + i * 0.8) * BOB_HEIGHT;
      });
    },
  };
}
