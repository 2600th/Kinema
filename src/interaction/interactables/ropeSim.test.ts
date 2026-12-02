import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { DEFAULT_PENDULUM, stepPendulum, VerletRope } from "./ropeSim";

const DT = 1 / 60;
const anchor = new THREE.Vector3(0, 5, 0);
const none = new THREE.Vector3();

function swingFrom(angleDeg: number, length: number) {
  const a = THREE.MathUtils.degToRad(angleDeg);
  return {
    grip: new THREE.Vector3(Math.sin(a) * length, 5 - Math.cos(a) * length, 0),
    velocity: new THREE.Vector3(),
  };
}

function maxAngle(state: ReturnType<typeof swingFrom>, length: number, steps: number, pump = none): number {
  let peak = 0;
  for (let i = 0; i < steps; i++) {
    stepPendulum(state, anchor, length, pump, DT);
    const offset = state.grip.clone().sub(anchor);
    expect(offset.length()).toBeCloseTo(length, 5);
    peak = Math.max(peak, THREE.MathUtils.radToDeg(offset.angleTo(new THREE.Vector3(0, -1, 0))));
  }
  return peak;
}

describe("stepPendulum", () => {
  it("keeps the grip on the rope's sphere and swings through the bottom", () => {
    const state = swingFrom(40, 3);
    maxAngle(state, 3, 30);
    // Released at 40°, it has dropped through the bottom within half a period (~1.7 s for 3 m).
    for (let i = 0; i < 40; i++) stepPendulum(state, anchor, 3, none, DT);
    expect(state.grip.x).toBeLessThan(0.5);
  });

  it("loses only a little height per swing to air drag", () => {
    const state = swingFrom(45, 3);
    const peak = maxAngle(state, 3, 240);
    expect(peak).toBeGreaterThan(40);
    expect(peak).toBeLessThanOrEqual(45.5);
  });

  it("builds a big swing from rest when the player pumps", () => {
    const state = swingFrom(0, 3);
    const pump = new THREE.Vector3(1, 0, 0);
    let peak = 0;
    for (let i = 0; i < 180; i++) {
      // Pump with the swing, like a player leaning into each pass.
      const dir = state.velocity.x >= 0 ? pump : pump.clone().negate();
      peak = Math.max(peak, maxAngle(state, 3, 1, dir));
    }
    expect(peak).toBeGreaterThan(45);
  });

  it("never swings past the cone limit", () => {
    const state = swingFrom(10, 3);
    const pump = new THREE.Vector3(1, 0, 0);
    const peak = maxAngle(state, 3, 600, pump);
    expect(peak).toBeLessThanOrEqual(THREE.MathUtils.radToDeg(DEFAULT_PENDULUM.maxAngle) + 0.01);
  });
});

describe("VerletRope", () => {
  it("hangs straight down at rest with segments at rest length", () => {
    const rope = new VerletRope(anchor, 4, 9);
    for (let i = 0; i < 120; i++) rope.step(DT, 9.81, 2);
    const tail = rope.positions[8];
    expect(tail.x).toBeCloseTo(0, 3);
    expect(tail.y).toBeCloseTo(1, 1);
  });

  it("runs taut from the anchor to a pinned grip and lets the rest dangle", () => {
    const rope = new VerletRope(anchor, 4, 9);
    const grip = new THREE.Vector3(2, 2, 0);
    for (let i = 0; i < 120; i++) rope.step(DT, 9.81, 2, 6, grip);
    expect(rope.positions[6].distanceTo(grip)).toBeLessThan(1e-6);
    expect(rope.positions[3].distanceTo(new THREE.Vector3(1, 3.5, 0))).toBeLessThan(1e-6);
    // The tail below the grip hangs under it.
    expect(rope.positions[8].y).toBeLessThan(grip.y);
  });
});
