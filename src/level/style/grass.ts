import type { GraphicsProfile } from "@core/UserSettings";
import * as THREE from "three";
import {
  attribute,
  cos,
  float,
  mix,
  modelWorldMatrix,
  positionLocal,
  sin,
  smoothstep,
  time,
  transformNormalToView,
  uniform,
  uv,
  vec3,
  vec4,
} from "three/tsl";
import { MeshStandardNodeMaterial } from "three/webgpu";
import { createRandom } from "./ToyboxClouds";

/**
 * Lawn for green ground: clumps of chunky toy blades that take the colour of the floor under
 * them, roll with the wind in travelling gusts and part around the hero's feet.
 *
 * One instanced draw call per patch. Every blade is lit as if it faced straight up, so a
 * lawn shades exactly like the ground it grows from instead of flickering blade by blade,
 * and it takes shadows without casting any. All motion runs in the vertex stage.
 */

export interface GrassPatchOptions {
  /** Size of the patch on the ground (m); the patch is centred on its origin. */
  width: number;
  depth: number;
  /** Colour of the ground the grass grows from. */
  color: number;
  seed: number;
  /** Tufts per square metre where the lawn is thickest. */
  density?: number;
  /** 1 covers the whole patch; lower values break it into meadows with bare ground between. */
  coverage?: number;
  /** Thin the lawn out over this many metres at the patch's edge, for a patch with no kerb around it. */
  feather?: number;
  /** Circles to leave bare, in patch coordinates. */
  keepClear?: ReadonlyArray<{ x: number; z: number; radius: number }>;
}

/** How much of each lawn is drawn per graphics profile. */
const DENSITY_BY_PROFILE: Record<GraphicsProfile, number> = {
  performance: 0.4,
  balanced: 0.75,
  cinematic: 1,
};

const TUFT_HEIGHT = 0.3;
const BLADE_SEGMENTS = 3;
/** Half-width of a blade at each ring from root to tip, as a share of its full width. */
const BLADE_PROFILE = [0.78, 1, 0.66, 0];
/** How far around the hero the blades lean away (m). */
const PUSH_RADIUS = 0.95;

let drawnShare = 1;
const pusher = uniform(new THREE.Vector3(0, -1000, 0));
const materials = new Map<number, MeshStandardNodeMaterial>();
let tuftGeometry: THREE.BufferGeometry | null = null;

/** Where the hero's feet are; blades within reach lean away and flatten. */
export function setGrassPusher(x: number, y: number, z: number): void {
  pusher.value.set(x, y, z);
}

/** Thin every lawn to suit the graphics profile; takes effect on the next frame. */
export function setGrassProfile(profile: GraphicsProfile): void {
  drawnShare = DENSITY_BY_PROFILE[profile];
}

/** One leaf: a strip that widens above the root, tapers to a point and curls outward. */
function addBlade(
  positions: number[],
  uvs: number[],
  indices: number[],
  yaw: number,
  height: number,
  width: number,
  curl: number,
): void {
  const first = positions.length / 3;
  const outX = Math.cos(yaw);
  const outZ = Math.sin(yaw);
  for (let ring = 0; ring <= BLADE_SEGMENTS; ring++) {
    const t = ring / BLADE_SEGMENTS;
    const reach = 0.03 + curl * t * t;
    const half = (width / 2) * BLADE_PROFILE[ring];
    for (const side of [-1, 1]) {
      positions.push(outX * reach - outZ * half * side, height * t * (1 - 0.12 * t), outZ * reach + outX * half * side);
      uvs.push(side * 0.5 + 0.5, t);
    }
    if (ring === BLADE_SEGMENTS) break;
    const a = first + ring * 2;
    indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
  }
}

/** A tuft: three leaves fanned outward around a taller one in the middle. */
function getTuftGeometry(): THREE.BufferGeometry {
  if (tuftGeometry) return tuftGeometry;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  addBlade(positions, uvs, indices, 0.3, TUFT_HEIGHT * 0.8, 0.09, 0.19);
  addBlade(positions, uvs, indices, 2.5, TUFT_HEIGHT * 0.68, 0.085, 0.22);
  addBlade(positions, uvs, indices, 4.5, TUFT_HEIGHT * 0.74, 0.085, 0.17);
  addBlade(positions, uvs, indices, 1.4, TUFT_HEIGHT, 0.08, 0.05);
  tuftGeometry = new THREE.BufferGeometry();
  tuftGeometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  tuftGeometry.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  tuftGeometry.setIndex(indices);
  // Lighting comes from the up-facing normal in the material; this keeps tools that expect
  // the attribute (merging, bounds helpers) happy.
  tuftGeometry.setAttribute(
    "normal",
    new THREE.Float32BufferAttribute(
      positions.map((_, i) => (i % 3 === 1 ? 1 : 0)),
      3,
    ),
  );
  return tuftGeometry;
}

function getGrassMaterial(groundColor: number): MeshStandardNodeMaterial {
  const cached = materials.get(groundColor);
  if (cached) return cached;

  const ground = new THREE.Color(groundColor);
  const root = uniform(ground.clone().multiplyScalar(0.8));
  const tip = uniform(ground.clone().lerp(new THREE.Color(0xf4ff9a), 0.3));
  const sunlit = uniform(ground.clone().lerp(new THREE.Color(0xfff27a), 0.24));

  // Per tuft: root x, root z (patch space), a random phase, a random shade.
  const tuft = attribute("tuft", "vec4");
  const height = uv().y;
  const bend = height.mul(height);
  const rootWorld = modelWorldMatrix.mul(vec4(tuft.x, 0, tuft.y, 1)).xyz;

  // Wind: slow bands that travel across the lawn, plus a flutter that differs tuft to tuft.
  const gust = sin(rootWorld.x.mul(0.24).add(rootWorld.z.mul(0.33)).sub(time.mul(1.15)))
    .mul(0.5)
    .add(0.5);
  const flutterX = sin(time.mul(2.9).add(tuft.z.mul(6.283)));
  const flutterZ = cos(time.mul(2.3).add(tuft.z.mul(9.42)));
  const swayX = gust.mul(0.075).add(flutterX.mul(0.018));
  const swayZ = gust.mul(0.045).add(flutterZ.mul(0.018));

  // The hero: blades lean away from the feet and lie lower, then spring back behind them.
  const away = rootWorld.xz.sub(pusher.xz);
  const distance = away.length();
  const level = float(1).sub(smoothstep(0.35, 1.1, rootWorld.y.sub(pusher.y).abs()));
  const press = float(1)
    .sub(smoothstep(0.12, PUSH_RADIUS, distance))
    .mul(level);
  const lean = away.div(distance.max(0.001)).mul(press.mul(0.2));

  const material = new MeshStandardNodeMaterial({ roughness: 0.72, metalness: 0 });
  material.side = THREE.DoubleSide;
  material.positionNode = vec3(
    positionLocal.x.add(swayX.add(lean.x).mul(bend)),
    positionLocal.y.mul(float(1).sub(press.mul(0.5))),
    positionLocal.z.add(swayZ.add(lean.y).mul(bend)),
  );
  material.normalNode = transformNormalToView(vec3(0, 1, 0));

  // Colour: ground-dark at the root, pale at the tip; broad sunlit drifts across the lawn,
  // a little shade variety per tuft, and tips that catch the light as a gust passes.
  const drift = sin(rootWorld.x.mul(0.31).add(sin(rootWorld.z.mul(0.19)).mul(1.9)))
    .mul(sin(rootWorld.z.mul(0.27).add(1.3)))
    .mul(0.5)
    .add(0.5);
  const blade = mix(root, mix(tip, sunlit, drift), height.pow(0.8));
  material.colorNode = blade.mul(tuft.w.mul(0.16).add(0.92)).mul(gust.mul(bend).mul(0.1).add(1));

  materials.set(groundColor, material);
  return material;
}

/** Smooth 0..1 field that decides where the meadows are. */
function meadow(x: number, z: number, seed: number): number {
  const a = Math.sin(x * 0.52 + seed * 1.3) * Math.cos(z * 0.47 + seed * 0.7);
  const b = Math.sin((x + z) * 0.21 + seed * 2.1) * 0.6;
  return THREE.MathUtils.clamp((a + b) * 0.45 + 0.5, 0, 1);
}

export function createGrassPatch(options: GrassPatchOptions): THREE.InstancedMesh {
  const { width, depth, color, seed, density = 26, coverage = 1, feather = 0, keepClear = [] } = options;
  const random = createRandom(seed);
  const wanted = Math.round(width * depth * density);
  const threshold = 1 - coverage;

  const matrices: THREE.Matrix4[] = [];
  const tufts: number[] = [];
  const dummy = new THREE.Object3D();
  for (let i = 0; i < wanted; i++) {
    const x = (random() - 0.5) * width;
    const z = (random() - 0.5) * depth;
    const turn = random() * Math.PI * 2;
    const size = 0.7 + random() * 0.6;
    const phase = random();
    const shade = random();
    // Meadow edges thin out and shrink instead of stopping dead.
    const edge = feather > 0 ? Math.min(width / 2 - Math.abs(x), depth / 2 - Math.abs(z)) / feather : 1;
    const cover =
      THREE.MathUtils.smoothstep(meadow(x, z, seed), threshold - 0.12, threshold + 0.12) * Math.min(1, edge + 0.15);
    if (random() > cover) continue;
    if (keepClear.some((spot) => Math.hypot(x - spot.x, z - spot.z) < spot.radius)) continue;

    const grown = size * (0.62 + 0.38 * cover);
    dummy.position.set(x, 0, z);
    dummy.rotation.set(0, turn, 0);
    dummy.scale.set(grown, grown * (0.85 + shade * 0.3), grown);
    dummy.updateMatrix();
    matrices.push(dummy.matrix.clone());
    tufts.push(x, z, phase, shade);
  }

  // The tuft attribute is per patch, so each patch gets its own copy of the shared blades.
  const geometry = getTuftGeometry().clone();
  geometry.setAttribute("tuft", new THREE.InstancedBufferAttribute(new Float32Array(tufts), 4));

  const patch = new THREE.InstancedMesh(geometry, getGrassMaterial(color), matrices.length);
  matrices.forEach((matrix, index) => {
    patch.setMatrixAt(index, matrix);
  });
  patch.instanceMatrix.needsUpdate = true;
  patch.name = "Grass";
  patch.castShadow = false;
  patch.receiveShadow = true;
  patch.computeBoundingSphere();
  // Tufts are stored in scatter order, so drawing the first share of them thins the lawn evenly.
  const total = matrices.length;
  patch.userData.tuftCount = total;
  patch.onBeforeRender = () => {
    patch.count = Math.ceil(total * drawnShare);
  };
  return patch;
}
