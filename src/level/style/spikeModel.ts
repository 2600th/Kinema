import * as THREE from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { createToyMaterial } from "./toyStyle";

/**
 * Toy spike strip: a dark tray with a glowing bed, packed with chunky round spikes whose
 * tips are dipped in the strip's accent colour. Built to any footprint; the spikes are one
 * merged mesh, so a strip is three draw calls however long it is.
 *
 * The model's origin is the middle of the tray, 7 cm above the floor it lies on.
 */

/** Height of the tray, and of the tallest spike above the tray's top. */
const TRAY_HEIGHT = 0.16;
export const SPIKE_HEIGHT = 0.54;
const TRAY_TOP = 0.09;
const EDGE = 0.3;
const SPACING_X = 0.5;
const SPACING_Z = 0.44;
const CREAM = new THREE.Color(0xfff6e8);

/** Outline of one spike, as [radius, height]: a collar, a fat cone, a rounded tip. */
const PROFILE: ReadonlyArray<readonly [number, number]> = [
  [0.2, 0],
  [0.2, 0.035],
  [0.165, 0.065],
  [0.125, 0.24],
  [0.07, 0.42],
  [0.034, 0.5],
  [0.012, 0.532],
  [0, SPIKE_HEIGHT],
];

let trayMaterial: THREE.MeshStandardMaterial | null = null;
let spikeMaterial: THREE.MeshStandardMaterial | null = null;
const bedMaterials = new Map<number, THREE.MeshStandardMaterial>();

function getBedMaterial(accent: number): THREE.MeshStandardMaterial {
  let material = bedMaterials.get(accent);
  if (!material) {
    // A deep shade of the accent with a low glow: a warm plate, not a neon sign.
    const shade = new THREE.Color(accent).multiplyScalar(0.5).getHex();
    material = createToyMaterial(shade, { roughness: 0.4, emissive: accent, emissiveIntensity: 0.28 });
    bedMaterials.set(accent, material);
  }
  return material;
}

/** One spike, cream at the collar and the accent colour at the tip. */
function createSpikeGeometry(accent: THREE.Color): THREE.BufferGeometry {
  const geometry = new THREE.LatheGeometry(
    PROFILE.map(([radius, height]) => new THREE.Vector2(radius, height)),
    14,
  ).toNonIndexed();
  const position = geometry.getAttribute("position");
  const colors = new Float32Array(position.count * 3);
  const color = new THREE.Color();
  for (let i = 0; i < position.count; i++) {
    const dipped = THREE.MathUtils.smoothstep(position.getY(i), SPIKE_HEIGHT * 0.22, SPIKE_HEIGHT * 0.66);
    color.copy(CREAM).lerp(accent, dipped);
    colors.set([color.r, color.g, color.b], i * 3);
  }
  geometry.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  return geometry;
}

/** Where the spikes stand on a strip: staggered rows that fill the footprint. */
export function spikeSpots(width: number, depth: number): Array<{ x: number; z: number; scale: number }> {
  const spanX = Math.max(0, width - EDGE * 2);
  const spanZ = Math.max(0, depth - EDGE * 2);
  const columns = Math.max(2, Math.floor(spanX / SPACING_X) + 1);
  const rows = Math.max(1, Math.floor(spanZ / SPACING_Z) + 1);
  const stepX = spanX / (columns - 1);
  const spots: Array<{ x: number; z: number; scale: number }> = [];
  for (let row = 0; row < rows; row++) {
    const offset = row % 2 === 1;
    const z = rows === 1 ? 0 : -spanZ / 2 + (spanZ * row) / (rows - 1);
    for (let column = 0; column < columns - (offset ? 1 : 0); column++) {
      const x = -spanX / 2 + stepX * (column + (offset ? 0.5 : 0));
      // Every third spike stands a little taller, so the row is not a ruler-straight line.
      spots.push({ x, z, scale: (column + row * 2) % 3 === 0 ? 1 : 0.86 });
    }
  }
  return spots;
}

/** Build a strip `width` by `depth` metres with tips and bed in `accent`. */
export function createSpikeStripModel(width: number, depth: number, accent: number): THREE.Group {
  trayMaterial ??= createToyMaterial(0x2b3460, { roughness: 0.42 });
  spikeMaterial ??= new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.3, metalness: 0.05 });

  const group = new THREE.Group();
  const tray = new THREE.Mesh(new RoundedBoxGeometry(width, TRAY_HEIGHT, depth, 3, 0.06), trayMaterial);
  tray.name = "SpikeTray";
  tray.position.y = TRAY_TOP - TRAY_HEIGHT / 2;
  tray.castShadow = true;
  tray.receiveShadow = true;

  const bed = new THREE.Mesh(new THREE.BoxGeometry(width - 0.22, 0.02, depth - 0.22), getBedMaterial(accent));
  bed.name = "SpikeBed";
  bed.position.y = TRAY_TOP;
  bed.receiveShadow = true;

  const spike = createSpikeGeometry(new THREE.Color(accent));
  const parts = spikeSpots(width, depth).map(({ x, z, scale }) => spike.clone().scale(1, scale, 1).translate(x, 0, z));
  const spikes = new THREE.Mesh(mergeGeometries(parts, false) ?? spike, spikeMaterial);
  for (const part of parts) part.dispose();
  spikes.name = "Spikes";
  spikes.position.y = TRAY_TOP;
  spikes.castShadow = true;
  spikes.receiveShadow = true;

  group.add(tray, bed, spikes);
  return group;
}
