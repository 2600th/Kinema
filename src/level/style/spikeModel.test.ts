import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { createSpikeStripModel, SPIKE_HEIGHT, spikeSpots } from "./spikeModel";

describe("spike strip", () => {
  it("fills its footprint with spikes and keeps them inside the tray", () => {
    for (const [width, depth] of [
      [3, 1.5],
      [12.4, 1.3],
      [4.6, 4],
    ]) {
      const spots = spikeSpots(width, depth);
      // Roughly one spike per 0.5 m by 0.44 m cell.
      expect(spots.length).toBeGreaterThan((width * depth) / 0.6);
      for (const spot of spots) {
        expect(Math.abs(spot.x)).toBeLessThanOrEqual(width / 2 - 0.29);
        expect(Math.abs(spot.z)).toBeLessThanOrEqual(depth / 2 - 0.29);
      }
    }
  });

  it("is a tray, a bed and one merged mesh of spikes no taller than a hero's knee", () => {
    const model = createSpikeStripModel(3, 1.5, 0xff7a38);
    expect(model.children.map((child) => child.name)).toEqual(["SpikeTray", "SpikeBed", "Spikes"]);
    const bounds = new THREE.Box3().setFromObject(model);
    expect(bounds.min.y).toBeCloseTo(-0.07);
    expect(bounds.max.y).toBeCloseTo(0.09 + SPIKE_HEIGHT);
    expect(bounds.max.x - bounds.min.x).toBeCloseTo(3);
    expect(bounds.max.z - bounds.min.z).toBeCloseTo(1.5);
  });
});
