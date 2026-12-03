import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { ballisticVelocity, solveElbow, solveFabrik } from "./ik";

const chain = (count: number, length: number) =>
  Array.from({ length: count }, (_, i) => new THREE.Vector3(0, i * length, 0));

describe("solveFabrik", () => {
  it("reaches a target in range, keeping the root and every bone length", () => {
    const joints = chain(7, 0.3);
    const lengths = Array(6).fill(0.3);
    const target = new THREE.Vector3(0.9, 0.8, 0.4);
    for (let i = 0; i < 4; i++) solveFabrik(joints, lengths, target);
    expect(joints[0].toArray()).toEqual([0, 0, 0]);
    expect(joints[6].distanceTo(target)).toBeLessThan(0.01);
    for (let i = 0; i < 6; i++) expect(joints[i].distanceTo(joints[i + 1])).toBeCloseTo(0.3, 5);
  });

  it("points straight at a target it cannot reach", () => {
    const joints = chain(4, 0.5);
    solveFabrik(joints, [0.5, 0.5, 0.5], new THREE.Vector3(10, 0, 0));
    expect(joints[3].x).toBeCloseTo(1.5);
    expect(joints[3].y).toBeCloseTo(0);
  });
});

describe("solveElbow", () => {
  it("puts the elbow a bone's length from both ends, on the pole's side", () => {
    const root = new THREE.Vector3(0, 1, 0);
    const target = new THREE.Vector3(0, 1.4, 0);
    const elbow = solveElbow(root, target, 0.24, 0.24, new THREE.Vector3(1, 0, 0), new THREE.Vector3());
    expect(elbow.distanceTo(root)).toBeCloseTo(0.24, 5);
    expect(elbow.distanceTo(target)).toBeCloseTo(0.24, 5);
    expect(elbow.x).toBeGreaterThan(0.1);
  });
});

describe("ballisticVelocity", () => {
  it("lands a throw on its target", () => {
    const from = new THREE.Vector3(0, 2, 0);
    const to = new THREE.Vector3(6, 0.5, -3);
    const velocity = ballisticVelocity(from, to, 1.1, 9.81, new THREE.Vector3());
    const landed = from
      .clone()
      .addScaledVector(velocity, 1.1)
      .add(new THREE.Vector3(0, -0.5 * 9.81 * 1.1 * 1.1, 0));
    expect(landed.distanceTo(to)).toBeLessThan(1e-6);
  });
});
