import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { BEACON_BEAM_HEIGHT, BEACON_ORB_HEIGHT, createBeaconModel } from "./beaconModel";
import {
  CHECKPOINT_FLAG_HIGH,
  CHECKPOINT_FLAG_LOW,
  CHECKPOINT_STAR_HEIGHT,
  createCheckpointModel,
  createCheckpointParts,
} from "./checkpointModel";

describe("checkpoint model", () => {
  it("stands on its origin, taller than the hero, with the star on top", () => {
    const model = createCheckpointModel(createCheckpointParts());
    // The ground ring is a glow half sunk into the floor; measure the post itself.
    model.ring.removeFromParent();
    const bounds = new THREE.Box3().setFromObject(model.root);
    // Nothing dips into the floor, the furled pennant included.
    expect(bounds.min.y).toBeCloseTo(0, 2);
    expect(bounds.max.y).toBeGreaterThan(3);
    expect(model.star.position.y).toBe(CHECKPOINT_STAR_HEIGHT);
  });

  it("waits with its pennant lowered, below where it flies once raised", () => {
    const model = createCheckpointModel(createCheckpointParts());
    expect(model.flag.position.y).toBe(CHECKPOINT_FLAG_LOW);
    expect(CHECKPOINT_FLAG_HIGH).toBeGreaterThan(CHECKPOINT_FLAG_LOW + 1);
    expect(model.flag.rotation.z).toBeLessThan(0);
  });

  it("shares geometry between checkpoints but gives each its own animated materials", () => {
    const parts = createCheckpointParts();
    const a = createCheckpointModel(parts);
    const b = createCheckpointModel(parts, 1.5);
    expect(a.star.geometry).toBe(b.star.geometry);
    expect(a.flagMaterial).not.toBe(b.flagMaterial);
    expect(b.ring.scale.x).toBe(1.5);
  });
});

describe("beacon model", () => {
  it("is a plinth with the orb at head height and a dark beam until it is lit", () => {
    const model = createBeaconModel();
    expect(model.orb.position.y).toBe(BEACON_ORB_HEIGHT);
    expect(model.beam.visible).toBe(false);
    expect(model.beamMaterial.opacity).toBe(0);
    model.beam.visible = true;
    const bounds = new THREE.Box3().setFromObject(model.root);
    expect(bounds.min.y).toBeCloseTo(0, 2);
    expect(bounds.max.y).toBeCloseTo(BEACON_BEAM_HEIGHT, 1);
  });

  it("fades its beam to nothing at the top", () => {
    const { beam } = createBeaconModel();
    const position = beam.geometry.getAttribute("position");
    const color = beam.geometry.getAttribute("color");
    let top = 0;
    let bottom = 0;
    for (let i = 0; i < position.count; i++) {
      if (position.getY(i) > position.getY(top)) top = i;
      if (position.getY(i) < position.getY(bottom)) bottom = i;
    }
    expect(color.getX(top)).toBeCloseTo(0, 5);
    expect(color.getX(bottom)).toBeCloseTo(1, 5);
  });
});
