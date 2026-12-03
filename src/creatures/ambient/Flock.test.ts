import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { createBirdGeometries, Flock } from "./Flock";

function seeded(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

describe("flock", () => {
  it("pecks on the ground until the hero runs in, then takes to the air", () => {
    const flock = new Flock(new THREE.Vector3(0, 0, 0), 6, seeded(3));
    const far = new THREE.Vector3(20, 0.6, 0);
    for (let i = 0; i < 120; i++) flock.update(1 / 60, i / 60, far);
    expect(flock.startled).toBe(false);
    expect(flock.birds.every((bird) => !bird.flying && bird.position.equals(bird.perch))).toBe(true);

    const near = new THREE.Vector3(1, 0.6, 0);
    for (let i = 0; i < 90; i++) flock.update(1 / 60, 2 + i / 60, near);
    expect(flock.startled).toBe(true);
    expect(flock.birds.every((bird) => bird.flying && bird.position.y > 1.2)).toBe(true);
  });

  it("comes back to its own perches once the hero has gone", () => {
    const flock = new Flock(new THREE.Vector3(5, 1, -3), 6, seeded(9));
    for (let i = 0; i < 120; i++) flock.update(1 / 60, i / 60, new THREE.Vector3(5, 1.6, -3));
    const away = new THREE.Vector3(40, 1.6, -3);
    for (let i = 0; i < 60 * 14; i++) flock.update(1 / 60, 2 + i / 60, away);
    expect(flock.startled).toBe(false);
    expect(flock.birds.every((bird) => !bird.flying && bird.position.equals(bird.perch))).toBe(true);
  });

  it("writes a body and two wings for every bird", () => {
    const flock = new Flock(new THREE.Vector3(0, 0, 0), 4, seeded(1));
    const { body, wing } = createBirdGeometries();
    const material = new THREE.MeshBasicMaterial();
    const meshes = [body, wing, wing].map((geometry) => new THREE.InstancedMesh(geometry, material, 6));
    flock.write(0.5, meshes[0], meshes[1], meshes[2], 2);
    const matrix = new THREE.Matrix4();
    const position = new THREE.Vector3();
    for (const mesh of meshes) {
      mesh.getMatrixAt(3, matrix);
      expect(position.setFromMatrixPosition(matrix).distanceTo(flock.birds[1].perch)).toBeLessThan(0.3);
    }
  });
});
