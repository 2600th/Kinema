import { DEFAULT_PLAYER_CONFIG } from "@core/constants";
import type RAPIER from "@dimforge/rapier3d";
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

describe("CharacterMotor gravity shaping", () => {
  const DT = 1 / 60;
  const GRAVITY = 9.81;
  const config = DEFAULT_PLAYER_CONFIG;
  /** What a ground jump launches at on flat ground (see GroundedMode.applyJumpImpulse). */
  const jumpSpeed = config.jumpForce * (1 + config.slopeJumpMultiplier);

  /** Fly an arc tick by tick with nothing underfoot and report its shape. */
  function fly(launch: (motor: CharacterMotor) => void, speed: number, releaseAfter = Number.POSITIVE_INFINITY) {
    const state = { vy: speed };
    const body = {
      translation: () => ({ x: 0, y: 50, z: 0 }),
      linvel: () => ({ x: 0, y: state.vy, z: 0 }),
      setLinvel: (v: { y: number }) => {
        state.vy = v.y;
      },
      setGravityScale: () => {},
    } as unknown as RAPIER.RigidBody;
    const physicsWorld = { castShape: () => null } as unknown as PhysicsWorld;
    const motor = new CharacterMotor();
    launch(motor);
    let height = 0;
    let peak = 0;
    let riseTime = 0;
    let time = 0;
    let released = false;
    while (height >= 0 && time < 10) {
      motor.queryGround(body, 0.5, new THREE.Quaternion(), config, physicsWorld, 0.6, DT);
      if (!released && time >= releaseAfter && state.vy > 0 && !motor.isJumpSuppressed) {
        motor.applyJumpCut(body, config);
        released = true;
      }
      motor.applyGravity(body, state.vy, false, config);
      state.vy -= GRAVITY * motor.gravityScale * DT;
      height += state.vy * DT;
      time += DT;
      if (height > peak) {
        peak = height;
        riseTime = time;
      }
    }
    return { peak, riseTime, airTime: time };
  }

  it("a held jump leaves fast, peaks at about two metres in under half a second and hangs there", () => {
    const arc = fly((motor) => motor.onJumpFired(true), jumpSpeed);
    expect(jumpSpeed).toBeGreaterThan(8.5);
    // Stepped at 60 Hz the arc tops out a little under the 2.0 m measured in the game.
    expect(arc.peak).toBeGreaterThan(1.8);
    expect(arc.peak).toBeLessThan(2.15);
    expect(arc.riseTime).toBeLessThan(0.52);
    // Air time is what gap sizes are built on: a running jump has to keep carrying about 5 m.
    expect(arc.airTime * config.moveSpeed).toBeGreaterThan(4.8);
  });

  it("a jump let go at once rises less than half as far", () => {
    const held = fly((motor) => motor.onJumpFired(true), jumpSpeed);
    const tapped = fly((motor) => motor.onJumpFired(true), jumpSpeed, 0);
    expect(tapped.peak).toBeGreaterThan(0.6);
    expect(tapped.peak).toBeLessThan(held.peak * 0.5);
  });

  it("an air jump rises like a jump, not like a bounce, even when fired on the way down", () => {
    const motor = new CharacterMotor();
    const body = { setGravityScale: () => {} } as unknown as RAPIER.RigidBody;
    motor.onJumpFired(true);
    // The velocity handed to applyGravity on the tick a jump fires is the one from before it.
    motor.applyGravity(body, -3, false, config);
    motor.applyGravity(body, 5, false, config);
    expect(motor.gravityScale).toBe(config.jumpRiseGravityScale);
  });

  it("a bounce or a knock-back rises under plain gravity, so pads keep the height they were built for", () => {
    const speed = 12;
    const arc = fly((motor) => motor.onJumpFired(), speed);
    const ballistic = (speed * speed) / (2 * GRAVITY);
    expect(arc.peak).toBeGreaterThan(ballistic - 0.2);
    expect(arc.peak).toBeLessThan(ballistic + 0.4);
  });

  it("landing ends a jump's rise: the next thing to lift the hero is not treated as that jump", () => {
    const motor = new CharacterMotor();
    const body = { setGravityScale: () => {} } as unknown as RAPIER.RigidBody;
    motor.onJumpFired(true);
    motor.endAscent();
    motor.applyGravity(body, 5, false, config);
    expect(motor.gravityScale).toBe(1);
  });
});

describe("CharacterMotor.queryGround over a steep strip", () => {
  const floatingDistance = DEFAULT_PLAYER_CONFIG.capsuleRadius + DEFAULT_PLAYER_CONFIG.floatHeight;
  const STEEP = { x: 0, y: 0.4, z: 0.917 };
  const FLAT = { x: 0, y: 1, z: 0 };

  /** `normalAt(dz)` is the ground normal `dz` metres along z from the point under the hero. */
  function standingAllowed(normalAt: (dz: number) => { x: number; y: number; z: number }): boolean {
    const body = {
      translation: () => ({ x: 0, y: 1, z: 0 }),
      linvel: () => ({ x: 0, y: 0, z: 0 }),
    } as unknown as RAPIER.RigidBody;
    const physicsWorld = {
      castShape: () => ({ time_of_impact: 0.04, collider: { parent: () => null } }),
      castRayAndGetNormal: (origin: { z: number }) => ({ normal: normalAt(origin.z) }),
      castRay: () => null,
    } as unknown as PhysicsWorld;
    return new CharacterMotor().queryGround(
      body,
      0.5,
      new THREE.Quaternion(),
      DEFAULT_PLAYER_CONFIG,
      physicsWorld,
      floatingDistance,
      1 / 60,
    ).standingSlopeAllowed;
  }

  it("keeps the hero grounded over a ramp's end face, which has walkable ground on both sides", () => {
    expect(standingAllowed((dz) => (Math.abs(dz) < 0.1 ? STEEP : FLAT))).toBe(true);
  });

  it("does not stand on a slope that stays steep uphill", () => {
    expect(standingAllowed((dz) => (dz < 0.1 ? STEEP : FLAT))).toBe(false);
  });
});
