import { type InputState, NULL_INPUT } from "@core/types";
import RAPIER from "@dimforge/rapier3d";
import { PhysicsWorld } from "@physics/PhysicsWorld";
import * as THREE from "three";
import { beforeAll, describe, expect, it } from "vitest";
import { CarController } from "./CarController";

const DT = 1 / 60;

function makeCar() {
  const physics = PhysicsWorld.create();
  const ground = physics.world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(0, -0.5, 0));
  physics.world.createCollider(RAPIER.ColliderDesc.cuboid(200, 0.5, 200), ground);
  const car = new CarController("car-test", new THREE.Vector3(0, 0.2, 0), physics, new THREE.Scene());
  return { physics, car };
}

/** Run the car's fixed tick the way Game does: controller, then world step, then pose sync. */
function step(physics: PhysicsWorld, car: CarController, steps: number, onStep?: () => void): void {
  for (let i = 0; i < steps; i++) {
    car.fixedUpdate(DT);
    physics.step();
    car.postPhysicsUpdate(DT);
    onStep?.();
  }
}

describe("car ride on flat ground", () => {
  beforeAll(async () => {
    await (RAPIER as unknown as { init?: () => Promise<void> }).init?.();
  });

  it("settles on all four wheels instead of rocking between axles", () => {
    const { physics, car } = makeCar();
    step(physics, car, 120);
    let minGrounded = 4;
    let minAxle = 2;
    step(physics, car, 60, () => {
      const state = car.getDebugState();
      minGrounded = Math.min(minGrounded, state.groundedWheelCount);
      minAxle = Math.min(minAxle, state.frontGroundedWheelCount, state.rearGroundedWheelCount);
    });
    expect(minGrounded).toBe(4);
    expect(minAxle).toBe(2);
  });

  it("sits still when parked and runs straight without buzzing in yaw", () => {
    const { physics, car } = makeCar();
    step(physics, car, 200);
    let parkedYaw = 0;
    step(physics, car, 30, () => {
      parkedYaw = Math.max(parkedYaw, Math.abs(car.getDebugState().yawRate));
    });
    car.enter({ ...NULL_INPUT, forward: true, moveY: 1 } as InputState);
    step(physics, car, 120);
    let drivingYaw = 0;
    step(physics, car, 30, () => {
      drivingYaw = Math.max(drivingYaw, Math.abs(car.getDebugState().yawRate));
    });
    expect(parkedYaw).toBeLessThan(0.02);
    expect(drivingYaw).toBeLessThan(0.02);
  });

  it("keeps both axles planted and turns while driving", () => {
    const { physics, car } = makeCar();
    step(physics, car, 60);
    car.enter({ ...NULL_INPUT, forward: true, moveY: 1 } as InputState);
    step(physics, car, 90);
    car.setInput({ ...NULL_INPUT, forward: true, moveY: 1, right: true, moveX: 1 } as InputState);
    const startYaw = car.getDebugState().headingYaw;
    let minAxle = 2;
    step(physics, car, 45, () => {
      const state = car.getDebugState();
      minAxle = Math.min(minAxle, state.frontGroundedWheelCount, state.rearGroundedWheelCount);
    });
    expect(minAxle).toBe(2);
    // Steering right turns the nose clockwise seen from above (yaw decreases).
    expect(car.getDebugState().headingYaw - startYaw).toBeLessThan(-0.6);
  });

  it("looks through trigger volumes and loose props to the ground under its wheels", () => {
    const { physics, car } = makeCar();
    const groundHandle = physics.world.bodies.getAll()[0].handle;
    const trigger = physics.world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(0, 0.12, 0));
    physics.world.createCollider(RAPIER.ColliderDesc.cuboid(4, 0.04, 4).setSensor(true), trigger);
    // A plank lying under the front axle: the car shoves props aside, it does not ride up on them.
    const plank = physics.world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(0, 0.05, 1.4));
    physics.world.createCollider(RAPIER.ColliderDesc.cuboid(2, 0.05, 0.3), plank);
    step(physics, car, 120);
    expect(car.getDebugState().wheelGroundHandles).toEqual([groundHandle, groundHandle, groundHandle, groundHandle]);
  });

  it("leaves the physics world free to dispose after a drive", () => {
    const { physics, car } = makeCar();
    step(physics, car, 30);
    car.dispose();
    expect(() => physics.dispose()).not.toThrow();
  });
});
