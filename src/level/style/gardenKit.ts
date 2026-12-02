import * as THREE from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { positionLocal, positionWorld, sin, time, vec3 } from "three/tsl";
import { MeshStandardNodeMaterial } from "three/webgpu";
import { createRandom } from "./ToyboxClouds";
import { createToyMaterial, TOY_PALETTE } from "./toyStyle";

/**
 * Scenery for the floating-garden levels: rock undersides and soft rims that turn a slab into
 * an island, trees and flower patches that sway, gates and balloons. Everything is static
 * geometry merged per material; motion (sway, bob) runs in the vertex stage, so nothing here
 * needs a per-frame update.
 */

function merge(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const merged = mergeGeometries(
    parts.map((part) => (part.index ? part.toNonIndexed() : part)),
    false,
  );
  if (!merged) throw new Error("gardenKit: parts could not be merged");
  return merged;
}

function mesh(geometry: THREE.BufferGeometry, material: THREE.Material, castShadow = true): THREE.Mesh {
  const result = new THREE.Mesh(geometry, material);
  result.castShadow = castShadow;
  result.receiveShadow = true;
  return result;
}

/** Paint every vertex of a geometry one colour (for meshes that mix colours in one draw call). */
function tint(geometry: THREE.BufferGeometry, color: number): THREE.BufferGeometry {
  const flat = geometry.index ? geometry.toNonIndexed() : geometry;
  const c = new THREE.Color(color);
  const count = flat.getAttribute("position").count;
  const colors = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) colors.set([c.r, c.g, c.b], i * 3);
  flat.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  return flat;
}

const lighten = (color: number, amount: number): number =>
  new THREE.Color(color).lerp(new THREE.Color(0xffffff), amount).getHex();

let rockMaterial: THREE.MeshStandardMaterial | null = null;
let swayMaterial: MeshStandardNodeMaterial | null = null;
let plainMaterial: THREE.MeshStandardMaterial | null = null;

function getRockMaterial(): THREE.MeshStandardMaterial {
  rockMaterial ??= new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, flatShading: true });
  return rockMaterial;
}

/** Vertex-coloured material for props that stand still. */
function getPlainMaterial(): THREE.MeshStandardMaterial {
  plainMaterial ??= new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5 });
  return plainMaterial;
}

/** Vertex-coloured material whose vertices lean with a slow wind, more the higher they sit. */
function getSwayMaterial(): MeshStandardNodeMaterial {
  if (!swayMaterial) {
    swayMaterial = new MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.55 });
    const lift = positionLocal.y.max(0);
    const phase = positionWorld.x.mul(0.35).add(positionWorld.z.mul(0.27));
    const lean = sin(time.mul(1.3).add(phase)).mul(lift).mul(0.035);
    swayMaterial.positionNode = vec3(positionLocal.x.add(lean), positionLocal.y, positionLocal.z.add(lean.mul(0.6)));
  }
  return swayMaterial;
}

/**
 * The rock an island hangs from. Origin at the centre of the slab's bottom face; the rock
 * tapers down from just inside the slab's footprint.
 */
export function createIslandUnderside(width: number, depth: number, seed: number): THREE.Mesh {
  const random = createRandom(seed);
  const drop = THREE.MathUtils.clamp(Math.min(width, depth) * 0.42, 0.9, 4.2);
  const geometry = new THREE.CylinderGeometry(0.5, 0.15, 1, 8, 3).toNonIndexed();
  const position = geometry.getAttribute("position");
  const colors = new Float32Array(position.count * 3);
  const high = new THREE.Color(TOY_PALETTE.rock);
  const low = new THREE.Color(0x5a4aa8);
  const jitter = new Map<string, number>();
  const shade = new THREE.Color();
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i);
    const y = position.getY(i);
    const z = position.getZ(i);
    // Same nudge for every copy of a corner, so facets stay closed.
    const key = `${x.toFixed(3)},${y.toFixed(3)},${z.toFixed(3)}`;
    let nudge = jitter.get(key);
    if (nudge === undefined) {
      nudge = y > 0.49 ? 1 : 0.86 + random() * 0.3;
      jitter.set(key, nudge);
    }
    position.setXYZ(i, x * nudge * width, (y - 0.5) * drop, z * nudge * depth);
    shade.copy(low).lerp(high, y + 0.5);
    colors.set([shade.r, shade.g, shade.b], i * 3);
  }
  geometry.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  geometry.computeVertexNormals();
  const underside = mesh(geometry, getRockMaterial(), false);
  underside.name = "IslandUnderside";
  return underside;
}

/** A soft rounded rim just under the top edge of a slab, in a lighter tint of its colour. */
export function createIslandRim(width: number, depth: number, color: number): THREE.Mesh {
  const rim = mesh(
    new RoundedBoxGeometry(width + 0.26, 0.34, depth + 0.26, 3, 0.16).translate(0, -0.2, 0),
    createToyMaterial(lighten(color, 0.38), { roughness: 0.5 }),
    false,
  );
  rim.name = "IslandRim";
  return rim;
}

const FOLIAGE = [TOY_PALETTE.mint, TOY_PALETTE.lime, 0x58c98a, TOY_PALETTE.teal] as const;
const BLOOMS = [TOY_PALETTE.coral, TOY_PALETTE.sunny, TOY_PALETTE.bubblegum, TOY_PALETTE.lilac, 0xffffff] as const;
const TRUNK = 0xb9825a;

/** A lollipop tree: a slim trunk under a cluster of round puffs. */
export function createRoundTree(height: number, seed: number): THREE.Mesh {
  const random = createRandom(seed);
  const leaf = FOLIAGE[Math.floor(random() * FOLIAGE.length)];
  const trunkHeight = height * 0.5;
  const crown = height * 0.3;
  const parts = [
    tint(
      new THREE.CylinderGeometry(height * 0.035, height * 0.055, trunkHeight, 8).translate(0, trunkHeight / 2, 0),
      TRUNK,
    ),
    tint(new THREE.IcosahedronGeometry(crown, 2).translate(0, trunkHeight + crown * 0.7, 0), leaf),
  ];
  for (let i = 0; i < 4; i++) {
    const angle = (i / 4) * Math.PI * 2 + random() * 0.8;
    const radius = crown * (0.55 + random() * 0.2);
    parts.push(
      tint(
        new THREE.IcosahedronGeometry(radius, 2).translate(
          Math.cos(angle) * crown * 0.62,
          trunkHeight + crown * (0.35 + random() * 0.5),
          Math.sin(angle) * crown * 0.62,
        ),
        i % 2 ? lighten(leaf, 0.14) : leaf,
      ),
    );
  }
  const tree = mesh(merge(parts), getSwayMaterial());
  tree.name = "RoundTree";
  return tree;
}

/** A stack of cones on a short trunk. */
export function createPineTree(height: number, seed: number): THREE.Mesh {
  const random = createRandom(seed);
  const leaf = random() > 0.5 ? TOY_PALETTE.teal : 0x35b38a;
  const parts = [
    tint(
      new THREE.CylinderGeometry(height * 0.05, height * 0.07, height * 0.25, 8).translate(0, height * 0.125, 0),
      TRUNK,
    ),
  ];
  for (let tier = 0; tier < 3; tier++) {
    const radius = height * (0.3 - tier * 0.07);
    const tall = height * 0.36;
    parts.push(
      tint(
        new THREE.ConeGeometry(radius, tall, 10).translate(0, height * (0.2 + tier * 0.22) + tall / 2, 0),
        lighten(leaf, tier * 0.1),
      ),
    );
  }
  const tree = mesh(merge(parts), getSwayMaterial());
  tree.name = "PineTree";
  return tree;
}

/** A scatter of flowers and grass tufts inside a circle, as one swaying mesh. */
export function createFlowerPatch(radius: number, count: number, seed: number): THREE.Mesh {
  const random = createRandom(seed);
  const parts: THREE.BufferGeometry[] = [];
  for (let i = 0; i < count; i++) {
    const angle = random() * Math.PI * 2;
    const distance = Math.sqrt(random()) * radius;
    const x = Math.cos(angle) * distance;
    const z = Math.sin(angle) * distance;
    if (i % 3 === 0) {
      // Leafy tuft: four flat leaves leaning out from the middle.
      const tall = 0.24 + random() * 0.14;
      for (let blade = 0; blade < 4; blade++) {
        parts.push(
          tint(
            new THREE.ConeGeometry(0.06, tall, 5)
              .scale(1, 1, 0.35)
              .translate(0, tall / 2, 0)
              .rotateZ(0.3 + random() * 0.25)
              .rotateY(angle + blade * (Math.PI / 2))
              .translate(x, 0, z),
            blade % 2 === 0 ? 0x7fd66a : 0x9be07a,
          ),
        );
      }
      continue;
    }
    const tall = 0.26 + random() * 0.2;
    const bloom = BLOOMS[Math.floor(random() * BLOOMS.length)];
    parts.push(
      tint(new THREE.CylinderGeometry(0.014, 0.018, tall, 5).translate(x, tall / 2, z), 0x49b96c),
      tint(new THREE.SphereGeometry(0.075, 8, 6).scale(1, 0.55, 1).translate(x, tall + 0.02, z), bloom),
      tint(new THREE.SphereGeometry(0.034, 6, 5).translate(x, tall + 0.05, z), TOY_PALETTE.sunny),
    );
  }
  const patch = mesh(merge(parts), getSwayMaterial(), false);
  patch.name = "FlowerPatch";
  return patch;
}

/** A round bush: three puffs hugging the ground. */
export function createBush(size: number, seed: number): THREE.Mesh {
  const random = createRandom(seed);
  const leaf = FOLIAGE[Math.floor(random() * FOLIAGE.length)];
  const parts = [-1, 0, 1].map((side) =>
    tint(
      new THREE.IcosahedronGeometry(size * (side === 0 ? 0.5 : 0.36), 2)
        .scale(1, 0.8, 1)
        .translate(side * size * 0.42, size * (side === 0 ? 0.36 : 0.26), random() * 0.1),
      side === 0 ? leaf : lighten(leaf, 0.12),
    ),
  );
  const bush = mesh(merge(parts), getSwayMaterial());
  bush.name = "Bush";
  return bush;
}

/** A gate to run through: two striped posts under an arch crowned with a star. */
export function createGate(width: number, height: number, color: number): THREE.Mesh {
  const half = width / 2;
  const parts: THREE.BufferGeometry[] = [];
  for (const side of [-1, 1]) {
    const bands = 5;
    const bandHeight = height / bands;
    for (let band = 0; band < bands; band++) {
      parts.push(
        tint(
          new THREE.CylinderGeometry(0.2, 0.2, bandHeight, 14).translate(side * half, bandHeight * (band + 0.5), 0),
          band % 2 ? 0xffffff : color,
        ),
      );
    }
    parts.push(tint(new THREE.CylinderGeometry(0.34, 0.4, 0.24, 16).translate(side * half, 0.12, 0), 0xffffff));
  }
  parts.push(
    tint(new THREE.TorusGeometry(half, 0.2, 10, 28, Math.PI).translate(0, height, 0), color),
    tint(new THREE.TorusGeometry(half, 0.09, 8, 28, Math.PI).translate(0, height, 0.2), TOY_PALETTE.sunny),
  );
  const star = new THREE.Shape();
  for (let i = 0; i < 10; i++) {
    const radius = i % 2 === 0 ? 0.52 : 0.24;
    const angle = (i / 10) * Math.PI * 2 + Math.PI / 2;
    if (i === 0) star.moveTo(Math.cos(angle) * radius, Math.sin(angle) * radius);
    else star.lineTo(Math.cos(angle) * radius, Math.sin(angle) * radius);
  }
  star.closePath();
  parts.push(
    tint(
      new THREE.ExtrudeGeometry(star, {
        depth: 0.16,
        bevelEnabled: true,
        bevelSize: 0.05,
        bevelThickness: 0.05,
        bevelSegments: 2,
      })
        .translate(0, 0, -0.08)
        .translate(0, height + half + 0.5, 0),
      TOY_PALETTE.sunny,
    ),
  );
  const gate = mesh(merge(parts), getPlainMaterial());
  gate.name = "Gate";
  return gate;
}

/** A hot-air balloon that bobs on the spot: a striped envelope, a basket and its ropes. */
export function createBalloon(color: number, seed: number): THREE.Mesh {
  const envelope = new THREE.SphereGeometry(2.2, 20, 14).scale(1, 1.18, 1).toNonIndexed();
  const position = envelope.getAttribute("position");
  const colors = new Float32Array(position.count * 3);
  const stripeA = new THREE.Color(color);
  const stripeB = new THREE.Color(0xffffff);
  for (let i = 0; i < position.count; i += 3) {
    // One colour per triangle, chosen by which of ten gores its centre falls in.
    const cx = (position.getX(i) + position.getX(i + 1) + position.getX(i + 2)) / 3;
    const cz = (position.getZ(i) + position.getZ(i + 1) + position.getZ(i + 2)) / 3;
    const gore = Math.floor(((Math.atan2(cz, cx) + Math.PI) / (Math.PI * 2)) * 10) % 2;
    const stripe = gore ? stripeA : stripeB;
    for (let v = 0; v < 3; v++) colors.set([stripe.r, stripe.g, stripe.b], (i + v) * 3);
  }
  envelope.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  envelope.translate(0, 3.6, 0);
  const parts = [
    envelope,
    tint(new THREE.CylinderGeometry(0.62, 0.9, 0.5, 14).translate(0, 1.15, 0), color),
    tint(new RoundedBoxGeometry(0.9, 0.7, 0.9, 2, 0.12).translate(0, 0, 0), 0xc98d5a),
    tint(new THREE.TorusGeometry(0.5, 0.06, 6, 16).rotateX(Math.PI / 2).translate(0, 0.36, 0), 0xa56f43),
  ];
  for (let i = 0; i < 4; i++) {
    const angle = (i / 4) * Math.PI * 2 + Math.PI / 4;
    parts.push(
      tint(
        new THREE.CylinderGeometry(0.016, 0.016, 0.85, 4)
          .translate(0, 0.72, 0)
          .translate(Math.cos(angle) * 0.42, 0, Math.sin(angle) * 0.42),
        0xa56f43,
      ),
    );
  }
  const material = new MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.55 });
  // Each balloon drifts up and down on its own clock.
  const bob = sin(time.mul(0.5).add(seed * 1.7)).mul(0.9);
  material.positionNode = vec3(positionLocal.x, positionLocal.y.add(bob), positionLocal.z);
  const balloon = mesh(merge(parts), material, false);
  balloon.name = "Balloon";
  // The bob moves vertices outside the static bounds.
  balloon.frustumCulled = false;
  return balloon;
}
