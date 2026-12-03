import { AUTOSTEP } from "@core/constants";
import type { PlayerConfig } from "@core/types";
import RAPIER from "@dimforge/rapier3d";
import type { PhysicsWorld } from "@physics/PhysicsWorld";
import * as THREE from "three";

// Pre-allocated vectors for ground queries — owned by the motor.
const _rayOrigin = new THREE.Vector3();
const _slopeRayOrigin = new THREE.Vector3();
const _slopeForward = new THREE.Vector3();
const _actualSlopeNormal = new THREE.Vector3(0, 1, 0);
const _standingForcePoint = new THREE.Vector3();
const _worldUp = new THREE.Vector3(0, 1, 0);

const _rapierDown = new RAPIER.Vector3(0, -1, 0);

// Pre-allocated Rapier vectors to avoid per-frame GC pressure.
const _rv3A = new RAPIER.Vector3(0, 0, 0);
const _rv3B = new RAPIER.Vector3(0, 0, 0);

// Shape cast sphere for ground detection (slightly smaller than capsule to avoid wall hits)
/** Radius of the sphere cast down from the capsule's lower end to find the ground. */
export const GROUND_PROBE_RADIUS = 0.25;
const _groundSphere = new RAPIER.Ball(GROUND_PROBE_RADIUS);

/** Longest time after a jump during which a still-rising body is kept ungrounded. */
const JUMP_ASCENT_SUPPRESS_SECONDS = 0.6;
/** Added to the falling gravity scale while a jump that was let go early is still rising. */
const JUMP_CUT_EXTRA_GRAVITY = 0.25;
/** Upward speed relative to the ground above which a body counts as rising off it. */
const JUMP_ASCENT_MIN_RISE_SPEED = 0.5;
const _identityQuat = new RAPIER.Quaternion(0, 0, 0, 1);
/** How far to each side of a steep reading under the hero the ground is sampled again. */
const LIP_PROBE_OFFSET = 0.28;

/** Set x/y/z on a pre-allocated RAPIER.Vector3 and return it. */
function _setRV(v: RAPIER.Vector3, x: number, y: number, z: number): RAPIER.Vector3 {
  v.x = x;
  v.y = y;
  v.z = z;
  return v;
}

function getBodyKind(body: RAPIER.RigidBody | null): string | null {
  if (!body) return null;
  const data = body.userData;
  if (typeof data !== "object" || data === null) return null;
  const kind = (data as { kind?: unknown }).kind;
  return typeof kind === "string" ? kind : null;
}

/** Raycast filter: skip sensors and vehicle colliders. */
export function notSensorOrVehicle(c: RAPIER.Collider): boolean {
  if (c.isSensor()) return false;
  const parent = c.parent();
  if (parent) {
    const ud = parent.userData as { kind?: string } | null;
    if (ud?.kind === "vehicle") return false;
  }
  return true;
}

const _stepRay = new RAPIER.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: -1, z: 0 });
/** How far past the capsule's rim the top of a step is looked for. */
const STEP_PROBE_PAST_RIM = 0.06;

/**
 * Whether the thing the capsule touches in direction (-nx, -nz) is a step: a ledge no taller
 * than `AUTOSTEP.maxHeight` with walkable ground on top. The capsule's round base meets a step's
 * edge at a steep angle, which on its own looks like a wall.
 */
function isStepLip(world: RAPIER.World, collider: RAPIER.Collider, nx: number, nz: number, walkableUp: number) {
  const len = Math.hypot(nx, nz);
  const body = collider.parent();
  if (len < 1e-4 || !body) return false;
  const pos = body.translation();
  const reach = (collider.radius() + STEP_PROBE_PAST_RIM) / len;
  const feetY = pos.y - collider.halfHeight() - collider.radius();
  _stepRay.origin.x = pos.x - nx * reach;
  _stepRay.origin.y = feetY + AUTOSTEP.maxHeight + 0.02;
  _stepRay.origin.z = pos.z - nz * reach;
  const top = world.castRayAndGetNormal(
    _stepRay,
    AUTOSTEP.maxHeight,
    true,
    undefined,
    undefined,
    collider,
    undefined,
    (other) => !other.isSensor(),
  );
  // No hit: nothing to step onto. A hit at the origin: the ray began inside something taller.
  return top !== null && top.timeOfImpact > 1e-4 && top.normal.y >= walkableUp;
}

/**
 * The steepest non-walkable surface the capsule is touching (a wall or a slope past
 * `maxSlopeAngle`), written to `out` as the surface normal facing the player. Ceilings,
 * walkable floors and the edges of steps are ignored. Returns false when there is no such contact.
 */
export function findSteepContactNormal(
  world: RAPIER.World,
  collider: RAPIER.Collider,
  maxSlopeAngle: number,
  out: THREE.Vector3,
): boolean {
  const walkableUp = Math.cos(maxSlopeAngle);
  let found = false;
  world.contactPairsWith(collider, (other) => {
    if (other.isSensor()) return;
    world.contactPair(collider, other, (manifold, flipped) => {
      if (manifold.numContacts() === 0) return;
      const n = manifold.normal();
      // The manifold normal points from the first collider to the second; face it at the player.
      const sign = flipped ? 1 : -1;
      const ny = n.y * sign;
      if (ny >= walkableUp || ny < -0.2) return;
      if (isStepLip(world, collider, n.x * sign, n.z * sign, walkableUp)) return;
      if (!found || ny < out.y) {
        out.set(n.x * sign, ny, n.z * sign);
        found = true;
      }
    });
  });
  return found;
}

const _steepNormal = new THREE.Vector3();

/**
 * Pushing into a wall or a too-steep slope lets the solver slide the capsule up its face.
 * Remove the horizontal part of `velocity` (x/z) that drives into such a surface.
 */
export function rejectPushIntoSteepContact(
  world: RAPIER.World,
  collider: RAPIER.Collider,
  maxSlopeAngle: number,
  velocity: { x: number; z: number },
): void {
  if (!findSteepContactNormal(world, collider, maxSlopeAngle, _steepNormal)) return;
  const len = Math.hypot(_steepNormal.x, _steepNormal.z);
  if (len < 1e-4) return;
  const nx = _steepNormal.x / len;
  const nz = _steepNormal.z / len;
  const into = velocity.x * nx + velocity.z * nz;
  if (into < 0) {
    velocity.x -= into * nx;
    velocity.z -= into * nz;
  }
}

export interface GroundInfo {
  closeToGround: boolean;
  movementGrounded: boolean;
  effectivelyGrounded: boolean;
  canJump: boolean;
  isGrounded: boolean;
  slopeAngle: number;
  slopeNormal: THREE.Vector3;
  standingSlopeAllowed: boolean;
  groundBody: RAPIER.RigidBody | null;
  floatingRayHit: RAPIER.ColliderShapeCastHit | null;
  groundedGrace: number;
  /** The standing force application point (bottom of capsule at ray hit). */
  standingForcePoint: THREE.Vector3;
}

/** Check if a body should receive ground reaction forces. */
export function shouldApplyGroundReaction(body: RAPIER.RigidBody | null): boolean {
  if (!body) return false;
  const data = body.userData;
  if (typeof data !== "object" || data === null) return true;
  const kind = (data as { kind?: unknown }).kind;
  return kind !== "throwable" && kind !== "vehicle";
}

/**
 * Handles ground detection, floating spring force, and gravity scaling.
 * Pure physics queries — knows nothing about input, FSM, crouch, grab, or carry.
 */
export class CharacterMotor {
  /** Frames to suppress grounded detection after a jump to prevent instant re-grounding. */
  private jumpSuppressGroundFrames = 0;
  /** Seconds left in which a body still rising from a jump is kept ungrounded. */
  private jumpAscentWindow = 0;
  private groundedGrace = 0;
  private currentGravityScale = 1;
  /**
   * What is carrying the hero upward: a jump still held, a jump let go early, or anything else
   * (a bounce pad, a stomp, a knock-back), which rises under plain gravity.
   */
  private ascent: "free" | "jump" | "cut" = "free";

  /**
   * Run ground queries and return the result. Does NOT mutate PlayerController state.
   */
  queryGround(
    body: RAPIER.RigidBody,
    capsuleHalfHeight: number,
    meshQuaternion: THREE.Quaternion,
    config: PlayerConfig,
    physicsWorld: PhysicsWorld,
    floatingDistance: number,
    dt: number,
  ): GroundInfo {
    const pos = body.translation();

    _rayOrigin.set(pos.x, pos.y - capsuleHalfHeight, pos.z);

    // Use a sphere shape cast instead of a zero-width ray for ground detection.
    // This prevents premature ungrounding on ledge edges where the capsule
    // (r=0.3) is still supported but a center ray would miss.
    const floatingShapeHit = physicsWorld.castShape(
      _setRV(_rv3A, _rayOrigin.x, _rayOrigin.y, _rayOrigin.z),
      _identityQuat,
      _rapierDown,
      _groundSphere,
      0,
      config.floatingRayLength,
      undefined,
      body,
      undefined,
      notSensorOrVehicle,
    );

    const closeToGround =
      floatingShapeHit !== null &&
      floatingShapeHit.time_of_impact < floatingDistance + config.floatingRayHitForgiveness;

    // Slope detection: two separate concerns.
    // 1. standingSlopeAllowed: Is the surface DIRECTLY UNDER the player walkable?
    //    Used for grounding/jump validation. Uses the floating ray origin (straight down).
    // 2. actualSlopeAngle/Normal: Forward probe for movement velocity projection on slopes.
    //    NOT used for grounding — prevents walls from blocking jumps on flat ground.
    let slopeAngle = 0;
    _actualSlopeNormal.set(0, 1, 0);
    let standingSlopeAllowed = true;

    if (closeToGround) {
      // Ground normal directly under the player for jump/grounding validation.
      const standingNormal = physicsWorld.castRayAndGetNormal(
        _setRV(_rv3A, _rayOrigin.x, _rayOrigin.y, _rayOrigin.z),
        _rapierDown,
        config.floatingRayLength,
        undefined,
        body,
      );
      if (standingNormal) {
        const n = standingNormal.normal;
        const walkableUp = Math.cos(config.slopeMaxAngle);
        standingSlopeAllowed =
          n.y > walkableUp || this.isLipBetweenWalkableGround(physicsWorld, body, n, walkableUp, config);
      }

      // Forward slope probe for movement velocity adjustment only.
      _slopeForward.set(0, 0, 1).applyQuaternion(meshQuaternion);
      _slopeRayOrigin.copy(_rayOrigin).addScaledVector(_slopeForward, config.slopeRayOriginOffset);
      const slopeRayHit = physicsWorld.castRay(
        _setRV(_rv3A, _slopeRayOrigin.x, _slopeRayOrigin.y, _slopeRayOrigin.z),
        _rapierDown,
        config.slopeRayLength,
        undefined,
        body,
        notSensorOrVehicle,
      );
      if (slopeRayHit) {
        const n = physicsWorld.castRayAndGetNormal(
          _setRV(_rv3A, _slopeRayOrigin.x, _slopeRayOrigin.y, _slopeRayOrigin.z),
          _rapierDown,
          config.slopeRayLength,
          undefined,
          body,
        );
        if (n) {
          _actualSlopeNormal.set(n.normal.x, n.normal.y, n.normal.z).normalize();
          slopeAngle = _actualSlopeNormal.angleTo(_worldUp);
        }
      }
    }

    const movementGrounded = closeToGround && standingSlopeAllowed;

    // Suppress grounded detection for a few frames after a jump to prevent
    // the ground probe from re-grounding the player on the same tick.
    if (this.jumpSuppressGroundFrames > 0) {
      this.jumpSuppressGroundFrames--;
    }
    // The probe reaches well past the float height, so a body rising off the ground stays in
    // range for several ticks; keep it airborne until it stops rising relative to the ground.
    let risingFromJump = false;
    if (this.jumpAscentWindow > 0) {
      this.jumpAscentWindow = Math.max(0, this.jumpAscentWindow - dt);
      const groundVelY = floatingShapeHit?.collider.parent()?.linvel().y ?? 0;
      risingFromJump = body.linvel().y - groundVelY > JUMP_ASCENT_MIN_RISE_SPEED;
      if (!risingFromJump) this.jumpAscentWindow = 0;
    }
    const effectivelyGrounded = movementGrounded && this.jumpSuppressGroundFrames <= 0 && !risingFromJump;

    if (effectivelyGrounded) {
      this.groundedGrace = config.coyoteTime;
    } else {
      this.groundedGrace = Math.max(0, this.groundedGrace - dt);
    }
    // isGrounded reflects actual ground contact; canJump keeps coyote forgiveness.
    const canJump = effectivelyGrounded || this.groundedGrace > 0;
    const isGrounded = effectivelyGrounded;

    // Compute standing force point for ground reaction forces.
    _standingForcePoint.set(
      _rayOrigin.x,
      floatingShapeHit ? _rayOrigin.y - floatingShapeHit.time_of_impact : _rayOrigin.y,
      _rayOrigin.z,
    );

    const standingBody = floatingShapeHit?.collider.parent() ?? null;
    const groundBody = canJump ? standingBody : null;

    return {
      closeToGround,
      movementGrounded,
      effectivelyGrounded,
      canJump,
      isGrounded,
      slopeAngle,
      slopeNormal: _actualSlopeNormal,
      standingSlopeAllowed,
      groundBody,
      floatingRayHit: floatingShapeHit,
      groundedGrace: this.groundedGrace,
      standingForcePoint: _standingForcePoint,
    };
  }

  /**
   * A steep reading straight under the hero is not always a steep slope: the end face of a ramp
   * and the side of a kerb are narrow strips with walkable ground on both sides. Look a short
   * way up and down the face; only a face that is steep on one side is somewhere to slide off.
   */
  private isLipBetweenWalkableGround(
    physicsWorld: PhysicsWorld,
    body: RAPIER.RigidBody,
    normal: { x: number; y: number; z: number },
    walkableUp: number,
    config: PlayerConfig,
  ): boolean {
    const len = Math.hypot(normal.x, normal.z);
    if (len < 1e-4) return false;
    const stepX = (normal.x / len) * LIP_PROBE_OFFSET;
    const stepZ = (normal.z / len) * LIP_PROBE_OFFSET;
    for (const side of [1, -1]) {
      const hit = physicsWorld.castRayAndGetNormal(
        _setRV(_rv3B, _rayOrigin.x + stepX * side, _rayOrigin.y, _rayOrigin.z + stepZ * side),
        _rapierDown,
        config.floatingRayLength,
        undefined,
        body,
        notSensorOrVehicle,
      );
      if (!hit || hit.normal.y <= walkableUp) return false;
    }
    return true;
  }

  /**
   * Apply floating spring force based on ground info.
   */
  applyFloatingSpring(
    body: RAPIER.RigidBody,
    groundInfo: GroundInfo,
    config: PlayerConfig,
    floatingDistance: number,
  ): void {
    if (!groundInfo.floatingRayHit || !groundInfo.canJump) return;

    const vel = body.linvel();
    const floatingForce =
      config.floatingSpringK * (floatingDistance - groundInfo.floatingRayHit.time_of_impact) -
      vel.y * config.floatingDampingC;
    body.applyImpulse(_setRV(_rv3A, 0, floatingForce, 0), false);

    const standingBody = groundInfo.floatingRayHit.collider.parent();
    if (standingBody && floatingForce > 0 && shouldApplyGroundReaction(standingBody)) {
      const reactionScale = getBodyKind(standingBody) === "floating-platform" ? 0.28 : 1;
      standingBody.applyImpulseAtPoint(
        _setRV(_rv3A, 0, -floatingForce * reactionScale, 0),
        _setRV(
          _rv3B,
          groundInfo.standingForcePoint.x,
          groundInfo.standingForcePoint.y,
          groundInfo.standingForcePoint.z,
        ),
        true,
      );
    }
  }

  /**
   * Apply gravity scaling (apex, falling, terminal velocity clamp).
   */
  applyGravity(body: RAPIER.RigidBody, currentVelY: number, canJump: boolean, config: PlayerConfig): void {
    if (currentVelY < -config.fallingMaxVelocity) {
      const lv = body.linvel();
      body.setLinvel(_setRV(_rv3A, lv.x, -config.fallingMaxVelocity, lv.z), true);
      this.setGravityScale(body, config.fallingGravityScale);
    } else {
      const airborne = !canJump;
      const atApex = airborne && Math.abs(currentVelY) < config.apexHangThreshold;
      const falling = currentVelY < 0 && airborne;
      // The velocity read here predates a jump fired this tick, so a fresh jump is never cleared.
      if (falling && this.jumpSuppressGroundFrames <= 0) this.ascent = "free";
      if (atApex) {
        this.setGravityScale(body, config.apexGravityScale);
      } else if (falling) {
        this.setGravityScale(body, config.fallingGravityScale);
      } else if (airborne && this.ascent === "jump") {
        this.setGravityScale(body, config.jumpRiseGravityScale);
      } else if (airborne && this.ascent === "cut") {
        this.setGravityScale(body, config.fallingGravityScale + JUMP_CUT_EXTRA_GRAVITY);
      } else {
        this.setGravityScale(body, 1);
      }
    }
  }

  /** Apply variable jump cut (called from PlayerController when jump key released while rising). */
  applyJumpCut(body: RAPIER.RigidBody, config: PlayerConfig): void {
    const jumpCutCeiling = config.jumpForce * 0.58;
    const lv = body.linvel();
    const newVy = Math.min(lv.y, jumpCutCeiling);
    body.setLinvel(_setRV(_rv3A, lv.x, newVy, lv.z), true);
    this.ascent = "cut";
    this.setGravityScale(body, config.fallingGravityScale + JUMP_CUT_EXTRA_GRAVITY);
  }

  /**
   * Call when the hero leaves the ground upward, to suppress ground detection. `playerJump` marks
   * a jump the player pressed: it rises under `jumpRiseGravityScale` and can be cut short.
   */
  onJumpFired(playerJump = false): void {
    this.jumpSuppressGroundFrames = 3;
    this.jumpAscentWindow = JUMP_ASCENT_SUPPRESS_SECONDS;
    this.ascent = playerJump ? "jump" : "free";
  }

  /** A jump with no ground under it to suppress (off a ladder): rises like any other jump. */
  beginJumpAscent(): void {
    this.ascent = "jump";
  }

  /** The hero is back on something: whatever carried them up is over. */
  endAscent(): void {
    this.ascent = "free";
  }

  /** Whether jump suppression is active (needed for variable jump cut timing). */
  get isJumpSuppressed(): boolean {
    return this.jumpSuppressGroundFrames > 0;
  }

  /** Current gravity scale. */
  get gravityScale(): number {
    return this.currentGravityScale;
  }

  /** Clear coyote time grace (e.g. when entering rope/ladder). */
  clearGroundedGrace(): void {
    this.groundedGrace = 0;
  }

  /** Reset all state (for spawn/respawn). */
  reset(): void {
    this.jumpSuppressGroundFrames = 0;
    this.jumpAscentWindow = 0;
    this.groundedGrace = 0;
    this.currentGravityScale = 1;
    this.ascent = "free";
  }

  /** Directly set gravity scale (used by ladder, rope, etc.). */
  setGravityScale(body: RAPIER.RigidBody, scale: number): void {
    if (Math.abs(this.currentGravityScale - scale) < 0.0001) return;
    this.currentGravityScale = scale;
    body.setGravityScale(scale, true);
  }
}
