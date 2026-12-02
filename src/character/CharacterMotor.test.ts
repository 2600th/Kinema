import { DEFAULT_PLAYER_CONFIG } from "@core/constants";
import type RAPIER from "@dimforge/rapier3d-compat";
import type { PhysicsWorld } from "@physics/PhysicsWorld";
import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { CharacterMotor, shouldApplyGroundReaction } from "./CharacterMotor";

describe("shouldApplyGroundReaction", () => {
  it("allows floating platforms to react to the player", () => {
    expect(shouldApplyGroundReaction({ userData: { kind: "floating-platform" } } as unknown as RAPIER.RigidBody)).toBe(
      true,
    );
  });

  it("still ignores throwables", () => {
    expect(shouldApplyGroundReaction({ userData: { kind: "throwable" } } as unknown as RAPIER.RigidBody)).toBe(false);
  });
});

describe("CharacterMotor.queryGround after a jump", () => {
  const DT = 1 / 60;
  const floatingDistance = DEFAULT_PLAYER_CONFIG.capsuleRadius + DEFAULT_PLAYER_CONFIG.floatHeight;

  /** Ground probe stub: flat static floor `toi` metres below the probe origin. */
  function createProbe() {
    const state = { vy: 0, toi: 0.04 };
    const groundBody = { linvel: () => ({ x: 0, y: 0, z: 0 }), userData: null };
    const body = {
      translation: () => ({ x: 0, y: 1, z: 0 }),
      linvel: () => ({ x: 0, y: state.vy, z: 0 }),
    } as unknown as RAPIER.RigidBody;
    const physicsWorld = {
      castShape: () => ({ time_of_impact: state.toi, collider: { parent: () => groundBody } }),
      castRayAndGetNormal: () => ({ normal: { x: 0, y: 1, z: 0 } }),
      castRay: () => null,
    } as unknown as PhysicsWorld;
    const motor = new CharacterMotor();
    const query = () =>
      motor.queryGround(body, 0.5, new THREE.Quaternion(), DEFAULT_PLAYER_CONFIG, physicsWorld, floatingDistance, DT);
    return { state, motor, query };
  }

  it("stays ungrounded while the body is still rising through probe range", () => {
    const { state, motor, query } = createProbe();
    expect(query().isGrounded).toBe(true);
    motor.onJumpFired();
    // Tick-by-tick samples recorded in the browser: still inside probe range for 8 ticks.
    const ascent: Array<[vy: number, toi: number]> = [
      [5.6, 0.14],
      [4.1, 0.21],
      [3.9, 0.27],
      [3.7, 0.34],
      [3.6, 0.41],
      [3.4, 0.5],
      [3.2, 0.6],
      [3.0, 0.69],
    ];
    for (const [vy, toi] of ascent) {
      state.vy = vy;
      state.toi = toi;
      expect(query().isGrounded).toBe(false);
    }
  });

  it("grounds again once the body comes back down", () => {
    const { state, motor, query } = createProbe();
    query();
    motor.onJumpFired();
    for (let i = 0; i < 4; i++) {
      state.vy = 4 - i;
      state.toi = 0.2 + i * 0.1;
      query();
    }
    state.vy = -2;
    state.toi = 0.3;
    expect(query().isGrounded).toBe(true);
  });

  it("does not suppress grounding forever if the body never descends", () => {
    const { state, motor, query } = createProbe();
    query();
    motor.onJumpFired();
    state.vy = 1;
    state.toi = 0.3;
    let grounded = false;
    for (let i = 0; i < 60 && !grounded; i++) grounded = query().isGrounded;
    expect(grounded).toBe(true);
  });
});
