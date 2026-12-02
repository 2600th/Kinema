import type { PlayerController } from "@character/PlayerController";
import { COLLISION_GROUP_WORLD, DEFAULT_CAMERA_CONFIG } from "@core/constants";
import type { EventBus } from "@core/EventBus";
import RAPIER from "@dimforge/rapier3d";
import { PhysicsWorld } from "@physics/PhysicsWorld";
import * as THREE from "three";
import { beforeAll, describe, expect, it } from "vitest";
import { OrbitFollowCamera } from "./OrbitFollowCamera";
import { nearPlaneReach } from "./platformerFraming";

const DT = 1 / 60;
const FLOOR_Y = 0;
const WALL_FACE_Z = 3;

/** A floor, a wall behind the start, and a camera following a bare body (no player needed). */
function createRig() {
  const physics = PhysicsWorld.create();
  const fixed = (x: number, y: number, z: number, hx: number, hy: number, hz: number) => {
    const body = physics.world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(x, y, z));
    physics.world.createCollider(
      RAPIER.ColliderDesc.cuboid(hx, hy, hz).setCollisionGroups(COLLISION_GROUP_WORLD),
      body,
    );
  };
  fixed(0, FLOOR_Y - 0.5, 0, 200, 0.5, 200);
  fixed(0, 5, WALL_FACE_Z + 0.5, 200, 5, 0.5);
  const body = physics.world.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(0, 0.5, 0));
  physics.step();

  const view = new THREE.PerspectiveCamera(65, 16 / 9, 0.1, 1000);
  const target = new THREE.Object3D();
  target.position.set(0, 0.5, 0);
  const bus = { on: () => () => {} } as unknown as EventBus;
  const camera = new OrbitFollowCamera(view, {} as PlayerController, physics, bus);
  camera.setTarget(target, { body });
  camera.snapToTarget();
  const reach = nearPlaneReach(view.near, view.fov, view.aspect);
  return { camera, view, target, reach };
}

describe("OrbitFollowCamera", () => {
  beforeAll(async () => {
    await (RAPIER as unknown as { init?: () => Promise<void> }).init?.();
  });

  it("starts at the raised resting tilt, looking down on its target", () => {
    const { camera, view } = createRig();
    camera.update(DT, 1);
    expect(view.getWorldDirection(new THREE.Vector3()).y).toBeCloseTo(-Math.sin(DEFAULT_CAMERA_CONFIG.restPitch), 2);
  });

  it("never lets the floor reach the near plane, however low the player tilts the view", () => {
    const { camera, view, reach } = createRig();
    camera.snapToAngle(Math.PI, DEFAULT_CAMERA_CONFIG.pitchMin);
    for (let frame = 0; frame < 120; frame++) {
      camera.update(DT, 1);
      expect(view.position.y - FLOOR_Y).toBeGreaterThan(reach);
    }
  });

  it("is stopped by a wall on the very frame an orbit swings it behind one", () => {
    const { camera, view, reach } = createRig();
    // Facing away from the wall first, then a whip round so the arm points straight into it.
    camera.snapToAngle(Math.PI, 0.3);
    for (let frame = 0; frame < 30; frame++) camera.update(DT, 1);
    camera.snapToAngle(0, 0.3);
    for (let frame = 0; frame < 90; frame++) {
      camera.update(DT, 1);
      expect(WALL_FACE_Z - view.position.z).toBeGreaterThan(reach);
    }
  });

  it("eases back out to full distance once nothing is in the way", () => {
    const { camera, view, target } = createRig();
    camera.snapToAngle(0, 0.3);
    for (let frame = 0; frame < 60; frame++) camera.update(DT, 1);
    expect(view.position.z).toBeLessThan(WALL_FACE_Z);
    camera.snapToAngle(Math.PI, 0.3);
    for (let frame = 0; frame < 240; frame++) camera.update(DT, 1);
    const pivot = new THREE.Vector3(
      target.position.x,
      target.position.y + DEFAULT_CAMERA_CONFIG.heightOffset,
      target.position.z,
    );
    expect(view.position.distanceTo(pivot)).toBeCloseTo(DEFAULT_CAMERA_CONFIG.distance, 1);
  });
});
