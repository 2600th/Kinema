import * as THREE from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { createRandom } from "./ToyboxClouds";
import { TOY_PALETTE } from "./toyStyle";

/**
 * Distant floating islands that give the showcase a horizon: grassy caps on faceted rock
 * cones, lollipop trees and stacks of giant toy blocks. Everything is instanced by part
 * (five draw calls in total), unlit by shadows, and far enough out that fog softens it into
 * the sky. Placement is seeded, so every load looks the same.
 */
export interface ToyboxIslandOptions {
  /** XZ rectangle of the play area; islands surround it. */
  bounds: THREE.Box2;
  /** Cloud-sea height; islands float above it. */
  seaY: number;
  /** Multiplies the island budget (1 = desktop default). */
  density?: number;
  seed?: number;
}

interface Placement {
  position: THREE.Vector3;
  scale: THREE.Vector3;
  rotationY: number;
  color: number;
}

const GRASS_COLORS = [TOY_PALETTE.mint, TOY_PALETTE.lime, 0x5fd889, 0x9be05a];
const ROCK_COLORS = [TOY_PALETTE.rock, TOY_PALETTE.lilac, 0x9d8be6, TOY_PALETTE.peach];
const CANOPY_COLORS = [
  TOY_PALETTE.coral,
  TOY_PALETTE.bubblegum,
  TOY_PALETTE.sunny,
  TOY_PALETTE.mint,
  TOY_PALETTE.lime,
  TOY_PALETTE.teal,
  TOY_PALETTE.tangerine,
];
const BLOCK_COLORS = [TOY_PALETTE.coral, TOY_PALETTE.sky, TOY_PALETTE.sunny, TOY_PALETTE.grape, TOY_PALETTE.aqua];

function pick<T>(random: () => number, items: readonly T[]): T {
  return items[Math.floor(random() * items.length) % items.length];
}

function buildInstanced(
  name: string,
  geometry: THREE.BufferGeometry,
  material: THREE.Material,
  placements: Placement[],
): THREE.InstancedMesh {
  const mesh = new THREE.InstancedMesh(geometry, material, Math.max(1, placements.length));
  mesh.name = name;
  mesh.count = placements.length;
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  mesh.userData.noRaycast = true;
  mesh.raycast = () => {};
  const matrix = new THREE.Matrix4();
  const rotation = new THREE.Quaternion();
  const axis = new THREE.Vector3(0, 1, 0);
  const color = new THREE.Color();
  placements.forEach((p, i) => {
    rotation.setFromAxisAngle(axis, p.rotationY);
    matrix.compose(p.position, rotation, p.scale);
    mesh.setMatrixAt(i, matrix);
    mesh.setColorAt(i, color.setHex(p.color));
  });
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  mesh.computeBoundingSphere();
  return mesh;
}

export function createToyboxIslands(options: ToyboxIslandOptions): THREE.Group {
  const random = createRandom(options.seed ?? 4242);
  const density = Math.max(0.2, options.density ?? 1);
  const center = options.bounds.getCenter(new THREE.Vector2());
  const size = options.bounds.getSize(new THREE.Vector2());

  const caps: Placement[] = [];
  const rocks: Placement[] = [];
  const trunks: Placement[] = [];
  const canopies: Placement[] = [];
  const blocks: Placement[] = [];

  const addIsland = (x: number, y: number, z: number, radius: number) => {
    const rotationY = random() * Math.PI * 2;
    const capHeight = radius * 0.28;
    caps.push({
      position: new THREE.Vector3(x, y, z),
      scale: new THREE.Vector3(radius, capHeight, radius),
      rotationY,
      color: pick(random, GRASS_COLORS),
    });
    rocks.push({
      position: new THREE.Vector3(x, y - capHeight * 0.5, z),
      scale: new THREE.Vector3(radius * 0.94, radius * (1.1 + random() * 0.6), radius * 0.94),
      rotationY,
      color: pick(random, ROCK_COLORS),
    });

    const topY = y + capHeight * 0.5;
    const trees = 1 + Math.floor(random() * 4);
    for (let t = 0; t < trees; t++) {
      const angle = random() * Math.PI * 2;
      const dist = radius * (0.15 + random() * 0.5);
      const tx = x + Math.cos(angle) * dist;
      const tz = z + Math.sin(angle) * dist;
      const height = radius * (0.35 + random() * 0.3);
      const canopy = height * (0.38 + random() * 0.14);
      trunks.push({
        position: new THREE.Vector3(tx, topY + height * 0.5, tz),
        scale: new THREE.Vector3(radius * 0.05, height, radius * 0.05),
        rotationY: 0,
        color: TOY_PALETTE.cream,
      });
      canopies.push({
        position: new THREE.Vector3(tx, topY + height + canopy * 0.6, tz),
        scale: new THREE.Vector3(canopy, canopy * 0.92, canopy),
        rotationY: random() * Math.PI,
        color: pick(random, CANOPY_COLORS),
      });
    }

    // Some islands carry a stack of giant toy blocks as a landmark silhouette.
    if (random() < 0.35) {
      const stack = 2 + Math.floor(random() * 2);
      const angle = random() * Math.PI * 2;
      const bx = x + Math.cos(angle) * radius * 0.45;
      const bz = z + Math.sin(angle) * radius * 0.45;
      let by = topY;
      for (let b = 0; b < stack; b++) {
        const s = radius * (0.3 - b * 0.06);
        blocks.push({
          position: new THREE.Vector3(bx, by + s * 0.5, bz),
          scale: new THREE.Vector3(s, s, s),
          rotationY: random() * Math.PI,
          color: pick(random, BLOCK_COLORS),
        });
        by += s;
      }
    }
  };

  // Flanking islands down both long sides of the play area, plus a few past each end.
  const flankCount = Math.round(22 * density);
  for (let i = 0; i < flankCount; i++) {
    const side = i % 2 === 0 ? -1 : 1;
    const x = center.x + side * (size.x * 0.5 + 38 + random() * 120);
    const z = center.y + (random() - 0.5) * (size.y + 120);
    const radius = 6 + random() * 11;
    addIsland(x, options.seaY + 6 + random() * 26, z, radius);
  }
  const endCount = Math.round(4 * density);
  for (let i = 0; i < endCount; i++) {
    const end = i % 2 === 0 ? -1 : 1;
    const x = center.x + (random() - 0.5) * (size.x + 160);
    const z = center.y + end * (size.y * 0.5 + 60 + random() * 90);
    addIsland(x, options.seaY + 8 + random() * 24, z, 8 + random() * 10);
  }

  const lit = (flatShading: boolean, roughness: number) =>
    new THREE.MeshStandardMaterial({ color: 0xffffff, roughness, metalness: 0, flatShading });

  const group = new THREE.Group();
  group.name = "ToyboxIslands";
  group.add(
    buildInstanced("IslandCaps", new THREE.CylinderGeometry(1, 0.94, 1, 28, 1), lit(false, 0.55), caps),
    buildInstanced(
      "IslandRocks",
      new THREE.ConeGeometry(1, 1, 7, 1).rotateX(Math.PI).translate(0, -0.5, 0),
      lit(true, 0.8),
      rocks,
    ),
    buildInstanced("IslandTreeTrunks", new THREE.CylinderGeometry(0.7, 1, 1, 8, 1), lit(false, 0.6), trunks),
    buildInstanced("IslandTreeCanopies", new THREE.IcosahedronGeometry(1, 2), lit(false, 0.45), canopies),
    buildInstanced("IslandToyBlocks", new RoundedBoxGeometry(1, 1, 1, 3, 0.12), lit(false, 0.38), blocks),
  );
  return group;
}
