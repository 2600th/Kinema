import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { createPeeperState, PEEPER_SLEEP_RANGE, PEEPER_WAKE_RANGE, Peeper, stepPeeper } from "./Peeper";

const run = (state: ReturnType<typeof createPeeperState>, distance: number, seconds: number, heroAirborne = false) => {
  for (let t = 0; t < seconds; t += 1 / 60) stepPeeper(state, { distance, heroAirborne }, 1 / 60);
};

describe("peeper", () => {
  it("stays shut until the hero comes near, then springs out past its rest and settles", () => {
    const state = createPeeperState();
    run(state, PEEPER_WAKE_RANGE + 2, 1);
    expect(state.awake).toBe(false);
    expect(state.extend).toBe(0);

    let peak = 0;
    for (let t = 0; t < 2.5; t += 1 / 60) {
      stepPeeper(state, { distance: 4, heroAirborne: false }, 1 / 60);
      peak = Math.max(peak, state.extend);
    }
    expect(state.awake).toBe(true);
    expect(peak).toBeGreaterThan(1.05);
    expect(state.extend).toBeCloseTo(1, 1);
  });

  it("does not flicker at the edge of its range, and packs away once the hero has left", () => {
    const state = createPeeperState();
    run(state, 4, 2);
    run(state, (PEEPER_WAKE_RANGE + PEEPER_SLEEP_RANGE) / 2, 1);
    expect(state.awake).toBe(true);
    run(state, PEEPER_SLEEP_RANGE + 1, 3);
    expect(state.awake).toBe(false);
    expect(state.extend).toBeLessThan(0.02);
  });

  it("gets excited only while the hero jumps close by", () => {
    const state = createPeeperState();
    run(state, 4, 1, true);
    expect(state.excitement).toBeGreaterThan(0.9);
    run(state, 4, 2, false);
    expect(state.excitement).toBeLessThan(0.05);
  });

  it("cranes its head toward the hero on a neck of whole beads that stays out of the box", () => {
    const peeper = new Peeper(0xff6f61, 0xffc93c, 0);
    peeper.root.position.set(10, 0, 5);
    const hero = new THREE.Vector3(13, 1.1, 5);
    for (let i = 0; i < 180; i++) peeper.update(1 / 60, i / 60, hero, { distance: 3, heroAirborne: false });
    const head = peeper.joints[peeper.joints.length - 1];
    expect(head.x).toBeGreaterThan(0.5);
    expect(head.y).toBeGreaterThan(1);
    // It keeps its distance from the hero's face.
    expect(head.clone().add(peeper.root.position).distanceTo(hero)).toBeGreaterThan(0.9);
    for (let i = 1; i < peeper.joints.length; i++) {
      expect(peeper.joints[i].distanceTo(peeper.joints[i - 1])).toBeLessThan(0.36);
      expect(peeper.joints[i].y).toBeGreaterThanOrEqual(0.45 - 1e-6);
    }
  });
});
