import RAPIER from "@dimforge/rapier3d";
import * as THREE from "three";
import { beforeAll, describe, expect, it } from "vitest";
import { findSteepContactNormal, rejectPushIntoSteepContact } from "./CharacterMotor";

const MAX_SLOPE = THREE.MathUtils.degToRad(45);

/** A capsule resting against a ramp of the given angle that rises toward -Z. */
function pressAgainstRamp(angleDeg: number) {
  const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
  const floor = world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(0, -0.5, 0));
  world.createCollider(RAPIER.ColliderDesc.cuboid(10, 0.5, 10), floor);
  const angle = THREE.MathUtils.degToRad(angleDeg);
  const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), angle);
  const ramp = world.createRigidBody(
    RAPIER.RigidBodyDesc.fixed().setTranslation(0, 0.8, -2).setRotation({ x: q.x, y: q.y, z: q.z, w: q.w }),
  );
  world.createCollider(RAPIER.ColliderDesc.cuboid(2, 0.2, 2.5), ramp);
  const player = world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(0, 0.7, 0.2).lockRotations());
  const collider = world.createCollider(RAPIER.ColliderDesc.capsule(0.35, 0.3).setFriction(0), player);
  for (let i = 0; i < 60; i++) {
    player.setLinvel({ x: 0, y: player.linvel().y, z: -3 }, true);
    world.step();
  }
  return { world, collider };
}

/** A capsule walked into a ledge of the given height that starts at z = -0.5. */
function pressAgainstLedge(height: number) {
  const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
  const floor = world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(0, -0.5, 0));
  world.createCollider(RAPIER.ColliderDesc.cuboid(10, 0.5, 10), floor);
  const ledge = world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(0, height / 2, -2.5));
  world.createCollider(RAPIER.ColliderDesc.cuboid(2, height / 2, 2), ledge);
  const player = world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(0, 0.66, 0.2).lockRotations());
  const collider = world.createCollider(RAPIER.ColliderDesc.capsule(0.35, 0.3).setFriction(0), player);
  const velocity = { x: 0, z: -3 };
  for (let i = 0; i < 90; i++) {
    velocity.x = 0;
    velocity.z = -3;
    rejectPushIntoSteepContact(world, collider, MAX_SLOPE, velocity);
    player.setLinvel({ x: velocity.x, y: player.linvel().y, z: velocity.z }, true);
    world.step();
  }
  return { world, player };
}

describe("steep contact rejection", () => {
  beforeAll(async () => {
    await (RAPIER as unknown as { init?: () => Promise<void> }).init?.();
  });

  it("finds a too-steep ramp the capsule is pushed against and strips the push into it", () => {
    const { world, collider } = pressAgainstRamp(63);
    const normal = new THREE.Vector3();
    expect(findSteepContactNormal(world, collider, MAX_SLOPE, normal)).toBe(true);
    // The face points back at the player (+Z) and is steeper than walkable.
    expect(normal.z).toBeGreaterThan(0.5);
    expect(normal.y).toBeLessThan(Math.cos(MAX_SLOPE));

    const velocity = { x: 1, z: -4 };
    rejectPushIntoSteepContact(world, collider, MAX_SLOPE, velocity);
    expect(velocity.z).toBeCloseTo(0, 5);
    expect(velocity.x).toBeCloseTo(1, 5);
    world.free();
  });

  it("lets the hero walk up a stair-height step", () => {
    const { world, player } = pressAgainstLedge(0.14);
    // Past the edge and standing on top of it.
    expect(player.translation().z).toBeLessThan(-1.5);
    expect(player.translation().y).toBeGreaterThan(0.75);
    world.free();
  });

  it("still stops the hero at a ledge too tall to step onto", () => {
    const { world, player } = pressAgainstLedge(0.6);
    expect(player.translation().z).toBeGreaterThan(-0.3);
    world.free();
  });

  it("leaves walkable slopes alone", () => {
    const { world, collider } = pressAgainstRamp(25);
    const velocity = { x: 0, z: -4 };
    rejectPushIntoSteepContact(world, collider, MAX_SLOPE, velocity);
    expect(velocity.z).toBe(-4);
    world.free();
  });
});
