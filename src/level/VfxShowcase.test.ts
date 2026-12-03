import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { createVfxShowcase, VFX_EFFECT_NAMES } from "./VfxShowcase";

const BASE = new THREE.Vector3(0, -0.7, -150);

function instanceMatrices(root: THREE.Object3D): number[] {
  const values: number[] = [];
  root.traverse((object) => {
    if (object instanceof THREE.InstancedMesh) values.push(...object.instanceMatrix.array);
  });
  return values;
}

describe("effects station", () => {
  it("builds one named prop per effect on the sign, standing on the bay floor", () => {
    const showcase = createVfxShowcase(BASE);
    expect(showcase.objects).toHaveLength(VFX_EFFECT_NAMES.length);
    expect(showcase.objects.map((object) => object.name)).toEqual([
      "VFX_BubbleMachine",
      "VFX_FireGroup",
      "VFX_ConfettiPopper",
      "VFX_RainCloud",
      "VFX_StarHoop",
    ]);
    for (const object of showcase.objects) expect(object.position.y).toBe(BASE.y);
    for (const solid of showcase.solids) expect(solid.center.y - solid.halfHeight).toBeCloseTo(BASE.y);
  });

  it("plays the same show from the clock alone, with every particle in a sane place", () => {
    const first = createVfxShowcase(BASE);
    const second = createVfxShowcase(BASE);
    for (let i = 0; i < 400; i++) {
      first.update(1 / 60);
      second.update(1 / 60);
    }
    const poses = first.objects.flatMap(instanceMatrices);
    expect(poses.length).toBeGreaterThan(0);
    expect(poses.every(Number.isFinite)).toBe(true);
    expect(second.objects.flatMap(instanceMatrices)).toEqual(poses);
    // Nothing strays more than a few metres from its prop.
    expect(Math.max(...poses.map(Math.abs))).toBeLessThan(8);
  });

  it("keeps the lights lit only as far as their effect needs", () => {
    const showcase = createVfxShowcase(BASE);
    const lights: THREE.PointLight[] = [];
    for (const object of showcase.objects) {
      object.traverse((child) => {
        if (child instanceof THREE.PointLight) lights.push(child);
      });
    }
    expect(lights.map((light) => light.name)).toEqual(["VFX_FireLight", "VFX_LightningFlashLight"]);
    expect(lights.every((light) => !light.castShadow)).toBe(true);
    // Two seconds after a strike the flash is out.
    for (let i = 0; i < 120; i++) showcase.update(1 / 60);
    expect(lights[1].intensity).toBeLessThan(0.01);
  });
});
