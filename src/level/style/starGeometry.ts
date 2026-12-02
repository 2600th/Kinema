import * as THREE from "three";

/**
 * The game's five-pointed star, chunky and bevelled, facing +Z and centred on the origin.
 * `radius` is the distance to a point; the model is `depth` thick before the bevel.
 */
export function createStarGeometry(radius = 0.27, depth = 0.08): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  for (let i = 0; i < 10; i++) {
    const r = i % 2 === 0 ? radius : radius * 0.46;
    const angle = (i / 10) * Math.PI * 2 + Math.PI / 2;
    const x = Math.cos(angle) * r;
    const y = Math.sin(angle) * r;
    if (i === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  }
  shape.closePath();
  const bevel = radius * 0.11;
  return new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: true,
    bevelSize: bevel,
    bevelThickness: bevel,
    bevelSegments: 2,
  }).translate(0, 0, -depth / 2);
}
