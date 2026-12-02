import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { createGrassPatch, setGrassProfile } from "./grass";

function roots(patch: THREE.InstancedMesh): THREE.Vector3[] {
  const matrix = new THREE.Matrix4();
  return Array.from({ length: patch.count }, (_, index) => {
    patch.getMatrixAt(index, matrix);
    return new THREE.Vector3().setFromMatrixPosition(matrix);
  });
}

const draw = (patch: THREE.InstancedMesh) => (patch.onBeforeRender as () => void)();

describe("grass patch", () => {
  it("stays inside its patch and off the spots it is told to keep clear", () => {
    const patch = createGrassPatch({
      width: 6,
      depth: 4,
      color: 0x8bd448,
      seed: 3,
      keepClear: [{ x: 1, z: 0.5, radius: 1.2 }],
    });
    const all = roots(patch);
    expect(all.length).toBeGreaterThan(200);
    for (const root of all) {
      expect(Math.abs(root.x)).toBeLessThanOrEqual(3);
      expect(Math.abs(root.z)).toBeLessThanOrEqual(2);
      expect(root.y).toBe(0);
      expect(Math.hypot(root.x - 1, root.z - 0.5)).toBeGreaterThanOrEqual(1.2);
    }
  });

  it("grows the same lawn from the same seed, and leaves bare ground when coverage is lower", () => {
    const options = { width: 8, depth: 8, color: 0x3ccf9c, seed: 9 };
    expect(roots(createGrassPatch(options))).toEqual(roots(createGrassPatch(options)));
    expect(createGrassPatch({ ...options, coverage: 0.5 }).count).toBeLessThan(createGrassPatch(options).count * 0.8);
  });

  it("takes shadows without casting any and tells the shader where each tuft is rooted", () => {
    const patch = createGrassPatch({ width: 4, depth: 4, color: 0x8bd448, seed: 5 });
    expect(patch.castShadow).toBe(false);
    expect(patch.receiveShadow).toBe(true);
    const tuft = patch.geometry.getAttribute("tuft");
    expect(tuft.count).toBe(patch.count);
    const [first] = roots(patch);
    expect(tuft.getX(0)).toBeCloseTo(first.x);
    expect(tuft.getY(0)).toBeCloseTo(first.z);
  });

  it("draws fewer tufts on lighter graphics profiles", () => {
    const patch = createGrassPatch({ width: 6, depth: 6, color: 0x8bd448, seed: 7 });
    const total = patch.count;
    setGrassProfile("performance");
    draw(patch);
    expect(patch.count).toBe(Math.ceil(total * 0.4));
    setGrassProfile("cinematic");
    draw(patch);
    expect(patch.count).toBe(total);
  });
});
