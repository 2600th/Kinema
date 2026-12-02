import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

/**
 * Toy coin geometry, axis along +Y (lay it on its side to face the player).
 *
 * The body is lathed so its faces dome slightly and its edge is rounded: a flat cylinder
 * catches one uniform tone from the sky, while curved faces sweep a highlight across the
 * coin as it spins. The trim (a raised lip and an embossed star on each face) is a single
 * merged mesh, so a coin stays at two draw calls.
 */
const RADIUS = 0.42;
const HALF_THICKNESS = 0.05;

export function createCoinBodyGeometry(): THREE.BufferGeometry {
  const profile = [
    new THREE.Vector2(0, -HALF_THICKNESS),
    new THREE.Vector2(RADIUS * 0.55, -HALF_THICKNESS * 0.9),
    new THREE.Vector2(RADIUS * 0.9, -HALF_THICKNESS * 0.72),
    new THREE.Vector2(RADIUS * 0.98, -HALF_THICKNESS * 0.42),
    new THREE.Vector2(RADIUS, 0),
    new THREE.Vector2(RADIUS * 0.98, HALF_THICKNESS * 0.42),
    new THREE.Vector2(RADIUS * 0.9, HALF_THICKNESS * 0.72),
    new THREE.Vector2(RADIUS * 0.55, HALF_THICKNESS * 0.9),
    new THREE.Vector2(0, HALF_THICKNESS),
  ];
  const geometry = new THREE.LatheGeometry(profile, 40);
  geometry.computeVertexNormals();
  return geometry;
}

function createStarShape(outer: number, inner: number): THREE.Shape {
  const shape = new THREE.Shape();
  for (let i = 0; i < 10; i++) {
    const radius = i % 2 === 0 ? outer : inner;
    const angle = Math.PI / 2 + (i * Math.PI) / 5;
    const x = Math.cos(angle) * radius;
    const y = Math.sin(angle) * radius;
    if (i === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  }
  shape.closePath();
  return shape;
}

export function createCoinTrimGeometry(): THREE.BufferGeometry {
  const star = new THREE.ExtrudeGeometry(createStarShape(0.19, 0.085), {
    depth: 0.012,
    bevelEnabled: true,
    bevelThickness: 0.014,
    bevelSize: 0.012,
    bevelSegments: 2,
    curveSegments: 1,
  });
  const lip = new THREE.TorusGeometry(RADIUS * 0.8, 0.022, 8, 40);
  const parts: THREE.BufferGeometry[] = [];
  for (const side of [1, -1]) {
    const faceY = side * HALF_THICKNESS * 0.86;
    // Extrusions grow along +Z; turn them so they stand out of each face.
    parts.push(
      star
        .clone()
        .rotateX(-side * (Math.PI / 2))
        .translate(0, faceY, 0),
    );
    parts.push(
      lip
        .clone()
        .rotateX(Math.PI / 2)
        .translate(0, side * HALF_THICKNESS * 0.78, 0),
    );
  }
  // Extrude carries uv + groups the torus lacks in the same layout; keep position/normal only.
  for (const part of parts) {
    for (const name of Object.keys(part.attributes)) {
      if (name !== "position" && name !== "normal") part.deleteAttribute(name);
    }
    part.clearGroups();
  }
  const merged = mergeGeometries(parts.map((p) => p.toNonIndexed()));
  star.dispose();
  lip.dispose();
  for (const part of parts) part.dispose();
  if (!merged) throw new Error("coin trim merge failed");
  return merged;
}
