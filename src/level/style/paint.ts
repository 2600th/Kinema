import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

/**
 * Vertex-painted toy models: a prop is built from a handful of primitive parts, each painted one
 * colour, and merged into a single geometry. Every such prop shares one material, so a model
 * with five colours still costs one draw call and no textures.
 */

/** Paint every vertex of a geometry one colour. Returns a non-indexed geometry, ready to merge. */
export function paint(geometry: THREE.BufferGeometry, color: number): THREE.BufferGeometry {
  const flat = geometry.index ? geometry.toNonIndexed() : geometry;
  const c = new THREE.Color(color);
  const count = flat.getAttribute("position").count;
  const colors = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) colors.set([c.r, c.g, c.b], i * 3);
  flat.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  return flat;
}

/**
 * Paint a geometry triangle by triangle: `pick` gets each triangle's centre (in the geometry's
 * own space) and returns its colour, which gives stripes and bands a crisp edge.
 */
export function paintByFace(
  geometry: THREE.BufferGeometry,
  pick: (center: THREE.Vector3) => number,
): THREE.BufferGeometry {
  const flat = geometry.index ? geometry.toNonIndexed() : geometry;
  const position = flat.getAttribute("position");
  const colors = new Float32Array(position.count * 3);
  const center = new THREE.Vector3();
  const corner = new THREE.Vector3();
  const color = new THREE.Color();
  for (let i = 0; i < position.count; i += 3) {
    center.set(0, 0, 0);
    for (let k = 0; k < 3; k++) center.add(corner.fromBufferAttribute(position, i + k));
    color.set(pick(center.multiplyScalar(1 / 3)));
    for (let k = 0; k < 3; k++) colors.set([color.r, color.g, color.b], (i + k) * 3);
  }
  flat.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  return flat;
}

/** Merge painted parts into one geometry. */
export function mergePainted(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const merged = mergeGeometries(
    parts.map((part) => (part.index ? part.toNonIndexed() : part)),
    false,
  );
  if (!merged) throw new Error("paint: parts could not be merged (a part is missing a colour, normal or uv)");
  for (const part of parts) part.dispose();
  return merged;
}

/** Mix a colour toward white. */
export const lighten = (color: number, amount: number): number =>
  new THREE.Color(color).lerp(new THREE.Color(0xffffff), amount).getHex();

/** Mix a colour toward the palette's ink, for the shaded side of a toy. */
export const deepen = (color: number, amount: number): number =>
  new THREE.Color(color).lerp(new THREE.Color(0x1c2748), amount).getHex();

/**
 * A glossy-plastic material of its own, for a painted prop whose material is changed while it is
 * in play: one that glows when the player can pick it up, say. Everything else shares
 * {@link getPaintMaterial}.
 */
export function createPaintMaterial(): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.42, metalness: 0 });
}

let paintMaterial: THREE.MeshStandardMaterial | null = null;

/** The one glossy-plastic material every painted prop shares. */
export function getPaintMaterial(): THREE.MeshStandardMaterial {
  paintMaterial ??= createPaintMaterial();
  return paintMaterial;
}

/** A painted prop: the shared material, casting and receiving shadows. */
export function paintedMesh(parts: THREE.BufferGeometry[], name: string): THREE.Mesh {
  const mesh = new THREE.Mesh(mergePainted(parts), getPaintMaterial());
  mesh.name = name;
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}
