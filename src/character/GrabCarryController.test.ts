import RAPIER from "@dimforge/rapier3d";
import * as THREE from "three";
import { beforeAll, describe, expect, it } from "vitest";
import { GrabCarryController } from "./GrabCarryController";

const DT = 1 / 60;
const PLAYER_RADIUS = 0.3;
const eventBus = { emit: () => {} } as never;

/** Ground slab, a 1 m box on it and (optionally) a curb 3 m along -Z. */
function makeWorld(withCurb: boolean) {
  const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
  const ground = world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(0, -0.5, 0));
  world.createCollider(RAPIER.ColliderDesc.cuboid(20, 0.5, 20), ground);
  if (withCurb) {
    const curb = world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(0, 0.25, -3));
    world.createCollider(RAPIER.ColliderDesc.cuboid(4, 0.25, 0.25), curb);
  }
  const box = world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(0, 0.5, 0));
  world.createCollider(RAPIER.ColliderDesc.cuboid(0.5, 0.5, 0.5).setMass(20).setFriction(0.7), box);
  for (let i = 0; i < 30; i++) world.step();
  return { world, box };
}

/** Walk the "player" along Z at `speed` while holding the box, stepping the world. */
function walk(
  grab: GrabCarryController,
  world: RAPIER.World,
  player: THREE.Vector3,
  speed: number,
  steps: number,
): number {
  let gap = 0;
  const velocity = new THREE.Vector3(0, 0, speed);
  for (let i = 0; i < steps; i++) {
    // Mirror GroundedMode: a box that runs ahead or lags holds the player back.
    const held = (speed < 0 && grab.grabSlack < -0.12) || (speed > 0 && grab.grabSlack > 0.12);
    velocity.z = held ? 0 : speed;
    player.addScaledVector(velocity, DT);
    gap = grab.updateGrab(player, velocity, DT).gap;
    world.step();
  }
  return gap;
}

describe("GrabCarryController grab", () => {
  // Unit tests run against the compat build (see vite.config), which loads its WASM in init().
  beforeAll(async () => {
    await (RAPIER as unknown as { init?: () => Promise<void> }).init?.();
  });

  it("holds the box just outside the player's capsule instead of snapping it inside", () => {
    const { world, box } = makeWorld(false);
    const grab = new GrabCarryController();
    grab.startGrab(box, new THREE.Vector3(0, 0.9, 1.2), PLAYER_RADIUS);
    expect(grab.isGrabbing).toBe(true);
    expect(grab.grabAxis?.z).toBeCloseTo(1, 5);
    const player = new THREE.Vector3(0, 0.9, 1.2);
    walk(grab, world, player, 0, 60);
    const face = box.translation().z + 0.5;
    expect(player.z - face).toBeGreaterThanOrEqual(PLAYER_RADIUS);
    world.free();
  });

  it("pushes the box until a wall stops it, then holds the player back", () => {
    const { world, box } = makeWorld(true);
    const grab = new GrabCarryController();
    const player = new THREE.Vector3(0, 0.9, 1.0);
    grab.startGrab(box, player, PLAYER_RADIUS);
    const gap = walk(grab, world, player, -2, 240);
    // Curb face at z = -2.75; the box (half 0.5) rests against it and never passes through.
    expect(box.translation().z).toBeGreaterThan(-2.3);
    expect(box.translation().z).toBeLessThan(-2.15);
    expect(gap).toBeLessThan(-0.1);
    expect(player.z - (box.translation().z + 0.5)).toBeGreaterThan(0.1);
    world.free();
  });

  it("drags the box along when pulling and keeps it on the ground", () => {
    const { world, box } = makeWorld(false);
    const grab = new GrabCarryController();
    const player = new THREE.Vector3(0, 0.9, 1.0);
    grab.startGrab(box, player, PLAYER_RADIUS);
    walk(grab, world, player, 1.5, 120);
    expect(box.translation().z).toBeGreaterThan(1.5);
    expect(box.translation().y).toBeCloseTo(0.5, 1);
    expect(Math.abs(box.translation().x)).toBeLessThan(0.02);
    world.free();
  });

  it("lets go when the box drops off a ledge", () => {
    const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
    const ledge = world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(0, -0.5, 2));
    world.createCollider(RAPIER.ColliderDesc.cuboid(5, 0.5, 2), ledge); // floor spans z 0..4
    const box = world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(0, 0.5, 0.6));
    world.createCollider(RAPIER.ColliderDesc.cuboid(0.5, 0.5, 0.5).setMass(20), box);
    for (let i = 0; i < 30; i++) world.step();
    const grab = new GrabCarryController();
    const player = new THREE.Vector3(0, 0.9, 1.6);
    grab.startGrab(box, player, PLAYER_RADIUS);
    let released = false;
    const velocity = new THREE.Vector3(0, 0, -1.5);
    for (let i = 0; i < 120 && !released; i++) {
      player.addScaledVector(velocity, DT);
      released = grab.updateGrab(player, velocity, DT).release;
      world.step();
    }
    expect(released).toBe(true);
    grab.endGrab(eventBus);
    expect(grab.isGrabbing).toBe(false);
    world.free();
  });
});
