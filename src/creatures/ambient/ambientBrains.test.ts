import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { BLINK_UNSEEN_SECONDS, BlinkToy, createBlinkState, stepBlink } from "./BlinkToy";
import { createMonkeyState, MONKEY_MAX_RANGE, MONKEY_MIN_RANGE, stepMonkey, TreeMonkey } from "./TreeMonkey";

describe("tree monkey", () => {
  const throwsIn = (distance: number, seconds: number) => {
    const state = createMonkeyState();
    let throws = 0;
    for (let t = 0; t < seconds; t += 1 / 60) if (stepMonkey(state, distance, 1 / 60)) throws++;
    return throws;
  };

  it("throws at a hero in range, with a pause between throws", () => {
    expect(throwsIn(8, 2.5)).toBe(1);
    expect(throwsIn(8, 12)).toBeGreaterThanOrEqual(2);
    expect(throwsIn(8, 12)).toBeLessThanOrEqual(3);
  });

  it("holds its fire when the hero is right below or far away", () => {
    expect(throwsIn(MONKEY_MIN_RANGE - 1, 10)).toBe(0);
    expect(throwsIn(MONKEY_MAX_RANGE + 3, 10)).toBe(0);
  });

  it("hangs from the branch with its hand up at the grip and throws from in front of the body", () => {
    const monkey = new TreeMonkey(3.4, 0);
    monkey.root.position.set(4, 0, -2);
    const hero = new THREE.Vector3(4, 0.6, 6);
    let thrown: THREE.Vector3 | null = null;
    for (let i = 0; i < 400 && !thrown; i++) {
      if (monkey.update(1 / 60, i / 60, hero, 8)) thrown = monkey.handWorld.clone();
    }
    expect(thrown).not.toBeNull();
    // Roughly at shoulder height under the branch, and never down in the ground.
    expect((thrown as THREE.Vector3).y).toBeGreaterThan(0.8);
    expect((thrown as THREE.Vector3).y).toBeLessThan(3.4 * 0.47 + 0.3);
    expect(Math.hypot((thrown as THREE.Vector3).x - 4, (thrown as THREE.Vector3).z + 2)).toBeLessThan(1.6);
  });
});

describe("blink toy", () => {
  it("changes once each time it is out of sight for long enough, and never while watched", () => {
    const state = createBlinkState();
    for (let i = 0; i < 300; i++) expect(stepBlink(state, true, 1 / 60, 6)).toBe(false);
    expect(state.index).toBe(0);

    // A flick of the camera is not enough.
    for (let t = 0; t < BLINK_UNSEEN_SECONDS * 0.5; t += 1 / 60) stepBlink(state, false, 1 / 60, 6);
    stepBlink(state, true, 1 / 60, 6);
    expect(state.index).toBe(0);

    for (let i = 0; i < 300; i++) stepBlink(state, false, 1 / 60, 6);
    expect(state.index).toBe(1);
    stepBlink(state, true, 1 / 60, 6);
    for (let i = 0; i < 60; i++) stepBlink(state, false, 1 / 60, 6);
    expect(state.index).toBe(2);
  });

  it("knows when the camera can see it", () => {
    const toy = new BlinkToy(0);
    const camera = new THREE.PerspectiveCamera(60, 16 / 9, 0.1, 500);
    camera.position.set(0, 1.5, 8);
    camera.lookAt(0, 1, 0);
    camera.updateMatrixWorld(true);
    expect(toy.inView(camera)).toBe(true);
    camera.lookAt(0, 1, 16);
    camera.updateMatrixWorld(true);
    expect(toy.inView(camera)).toBe(false);
  });
});
