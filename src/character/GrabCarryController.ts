import type { EventBus } from "@core/EventBus";
import RAPIER from "@dimforge/rapier3d";
import * as THREE from "three";

// Pre-allocated vectors used only by grab/carry logic.
const _carryTarget = new THREE.Vector3();
const _toPlayer = new THREE.Vector3();

// Pre-allocated Rapier vectors for grab/carry operations.
const _rv3A = new RAPIER.Vector3(0, 0, 0);
const _rv3B = new RAPIER.Vector3(0, 0, 0);
const _rqA = new RAPIER.Quaternion(0, 0, 0, 1);

/** Gap kept between the player capsule and the grabbed face, so the two never touch. */
const GRAB_FACE_GAP = 0.06;
/** How hard the box chases its rest spot (1/s) and the speed cap of that chase (m/s). */
const GRAB_FOLLOW_GAIN = 12;
const GRAB_MAX_SPEED = 5;
/** The grab lets go when the box drops this far (off a ledge) or falls this far behind. */
const GRAB_DROP_RELEASE = 0.25;
const GRAB_SEPARATION_RELEASE = 0.9;

/** Outcome of one grab step: how far the box sits from its rest spot, and whether to let go. */
export interface GrabStepResult {
  /** Axial distance the player sits beyond the rest spot: < 0 the box is stuck ahead, > 0 it lags behind. */
  gap: number;
  release: boolean;
}

type CuboidColliderLike = RAPIER.Collider & {
  halfExtents?: () => { x: number; y: number; z: number };
};

/** Set x/y/z on a pre-allocated RAPIER.Vector3 and return it. */
function _setRV(v: RAPIER.Vector3, x: number, y: number, z: number): RAPIER.Vector3 {
  v.x = x;
  v.y = y;
  v.z = z;
  return v;
}

/** Set x/y/z/w on a pre-allocated RAPIER.Quaternion and return it. */
function _setRQ(q: RAPIER.Quaternion, x: number, y: number, z: number, w: number): RAPIER.Quaternion {
  q.x = x;
  q.y = y;
  q.z = z;
  q.w = w;
  return q;
}

export interface CarryableObject {
  readonly id: string;
  readonly body: RAPIER.RigidBody;
  readonly collider: RAPIER.Collider;
  readonly mesh: THREE.Object3D;
  readonly throwForce: number;
}

/**
 * Manages grab (kinematic position-lock) and carry (overhead hold + throw/drop)
 * interactions. Extracted from PlayerController to isolate grab/carry state and
 * keep the main controller focused on locomotion.
 */
export class GrabCarryController {
  // -- Grab state --
  private grabbedBody: RAPIER.RigidBody | null = null;
  private grabDistance = 1.2;
  private grabOriginalY = 0;
  private grabFaceNormal: THREE.Vector3 | null = null;
  private grabAnchorPerp = 0; // perpendicular position component at grab time
  private grabWeightMult = 1.0;
  private grabGap = 0;

  // -- Carry state --
  private carriedObject: CarryableObject | null = null;
  private carriedBodyType: number | null = null;
  private carriedActiveCollisionTypes: number | null = null;
  private carriedGravityScale: number | null = null;
  private carriedCollisionGroups: number | null = null;

  get isGrabbing(): boolean {
    return this.grabbedBody !== null;
  }

  get isCarrying(): boolean {
    return this.carriedObject !== null;
  }

  /** The rigidbody of the currently carried object, if any. */
  get carriedBody(): RAPIER.RigidBody | null {
    return this.carriedObject?.body ?? null;
  }

  /** Face normal of the grabbed box face (push direction). Null if no axis lock. */
  get grabAxis(): THREE.Vector3 | null {
    return this.grabFaceNormal;
  }

  /** Weight multiplier for grab movement speed (1.0 = no slowdown). */
  get weightMultiplier(): number {
    return this.grabWeightMult;
  }

  /** Last grab step's gap (see GrabStepResult.gap); 0 when not grabbing. */
  get grabSlack(): number {
    return this.grabGap;
  }

  /** The currently grabbed physics body (for reading velocity). */
  get grabbedRigidBody(): RAPIER.RigidBody | null {
    return this.grabbedBody;
  }

  /**
   * Where the held box scrapes the floor: writes its base centre into `out` and returns its
   * planar speed and footprint half-width, or null when nothing is held or it has no box shape.
   */
  getGrabScrape(out: THREE.Vector3): { speed: number; halfWidth: number } | null {
    const body = this.grabbedBody;
    const he = (body?.collider(0) as CuboidColliderLike | undefined)?.halfExtents?.();
    if (!body || !he) return null;
    const p = body.translation();
    const v = body.linvel();
    out.set(p.x, p.y - he.y, p.z);
    return { speed: Math.hypot(v.x, v.z), halfWidth: Math.max(he.x, he.z) };
  }

  // ── Grab ────────────────────────────────────────────────────────────

  /**
   * Take hold of a box. It stays a dynamic body, so walls stop it and ledges drop it; each
   * step its velocity chases a rest spot just outside the player's capsule along the grabbed
   * face's axis (see updateGrab). Rotation is locked so the box slides instead of tumbling.
   */
  startGrab(
    body: RAPIER.RigidBody,
    playerPosition: THREE.Vector3,
    playerRadius: number,
    _offset?: THREE.Vector3,
    grabWeight?: number,
  ): void {
    if (this.grabbedBody || this.carriedObject) return;
    this.grabbedBody = body;
    this.grabWeightMult = grabWeight ?? 1.0;
    this.grabGap = 0;
    this.grabOriginalY = body.translation().y;
    body.setAngvel(_setRV(_rv3B, 0, 0, 0), true);
    body.lockRotations(true, true);

    const faceExtent = this.computeGrabFace(body, playerPosition);
    if (this.grabFaceNormal) {
      const n = this.grabFaceNormal;
      const bodyPos = body.translation();
      const current = n.x * (playerPosition.x - bodyPos.x) + n.z * (playerPosition.z - bodyPos.z);
      const rest = faceExtent + playerRadius + GRAB_FACE_GAP;
      // Hold from where the player stands, but never inside the box and never far off.
      this.grabDistance = Math.min(Math.max(current, rest), rest + 0.25);
    }
  }

  /**
   * Find which horizontal box face the player is closest to and lock the grab axis.
   * Returns the box's half-extent along that axis (0 when there is no cuboid to read).
   */
  private computeGrabFace(body: RAPIER.RigidBody, playerPosition: THREE.Vector3): number {
    const collider = body.collider(0);
    if (!collider) {
      this.grabFaceNormal = null;
      return 0;
    }

    const bodyPos = body.translation();
    const bodyRot = body.rotation();
    const q = new THREE.Quaternion(bodyRot.x, bodyRot.y, bodyRot.z, bodyRot.w);

    // Get half-extents for a cuboid collider
    const he = (collider as CuboidColliderLike).halfExtents?.();
    if (!he) {
      this.grabFaceNormal = null;
      return 0;
    }

    // Test 4 horizontal face normals rotated by body orientation
    const normals: THREE.Vector3[] = [
      new THREE.Vector3(1, 0, 0).applyQuaternion(q),
      new THREE.Vector3(-1, 0, 0).applyQuaternion(q),
      new THREE.Vector3(0, 0, 1).applyQuaternion(q),
      new THREE.Vector3(0, 0, -1).applyQuaternion(q),
    ];
    _toPlayer.set(playerPosition.x - bodyPos.x, 0, playerPosition.z - bodyPos.z).normalize();

    let bestDot = -Infinity;
    let bestIdx = 0;
    for (let i = 0; i < 4; i++) {
      // Pick the face whose outward normal points most toward the player
      const dot = normals[i].x * _toPlayer.x + normals[i].z * _toPlayer.z;
      if (dot > bestDot) {
        bestDot = dot;
        bestIdx = i;
      }
    }

    this.grabFaceNormal = normals[bestIdx].clone();
    // Store the perpendicular component of the box position at grab time
    // (perpendicular to the face normal in the XZ plane)
    const perp = this.grabFaceNormal.z * bodyPos.x - this.grabFaceNormal.x * bodyPos.z;
    this.grabAnchorPerp = perp;
    return bestIdx < 2 ? he.x : he.z;
  }

  endGrab(eventBus: EventBus): void {
    if (!this.grabbedBody) return;
    this.releaseGrabBody();
    eventBus.emit("interaction:grabEnd", undefined);
  }

  /**
   * Drive the grabbed box for one fixed step. Its horizontal velocity chases the rest spot
   * on the grab axis (and back onto the axis sideways); vertical velocity is left to gravity.
   */
  updateGrab(playerPosition: THREE.Vector3, playerVelocity: THREE.Vector3, dt: number): GrabStepResult {
    const body = this.grabbedBody;
    if (!body) return { gap: 0, release: false };
    const n = this.grabFaceNormal;
    const pos = body.translation();
    const vel = body.linvel();
    if (!n) {
      // Not a cuboid: hold it in place in front of the player without an axis lock.
      body.setLinvel(_setRV(_rv3A, 0, vel.y, 0), true);
      return { gap: 0, release: pos.y < this.grabOriginalY - GRAB_DROP_RELEASE };
    }

    const playerAxis = n.x * playerPosition.x + n.z * playerPosition.z;
    const boxAxis = n.x * pos.x + n.z * pos.z;
    const gap = playerAxis - boxAxis - this.grabDistance;
    this.grabGap = gap;

    const reach = Math.max(dt, 1e-3);
    // Feed the player's own axial speed forward so the box keeps pace without lagging,
    // and let the gain close whatever gap remains.
    const playerAxialSpeed = n.x * playerVelocity.x + n.z * playerVelocity.z;
    const axial = THREE.MathUtils.clamp(playerAxialSpeed + gap * GRAB_FOLLOW_GAIN, -GRAB_MAX_SPEED, GRAB_MAX_SPEED);
    // perp axis (nz, 0, -nx): pull the box back onto the line it was grabbed on.
    const perpError = this.grabAnchorPerp - (n.z * pos.x - n.x * pos.z);
    const lateral = THREE.MathUtils.clamp(perpError / reach, -GRAB_MAX_SPEED, GRAB_MAX_SPEED) * 0.5;
    body.setLinvel(_setRV(_rv3A, n.x * axial + n.z * lateral, vel.y, n.z * axial - n.x * lateral), true);

    const dropped = pos.y < this.grabOriginalY - GRAB_DROP_RELEASE;
    return { gap, release: dropped || Math.abs(gap) > GRAB_SEPARATION_RELEASE };
  }

  private releaseGrabBody(): void {
    const body = this.grabbedBody;
    if (!body) return;
    body.lockRotations(false, true);
    this.grabbedBody = null;
    this.grabFaceNormal = null;
    this.grabWeightMult = 1.0;
    this.grabGap = 0;
  }

  // ── Carry ───────────────────────────────────────────────────────────

  startCarry(object: CarryableObject): void {
    if (this.carriedObject || this.grabbedBody) return;
    this.carriedObject = object;
    this.carriedBodyType = object.body.bodyType();
    this.carriedGravityScale = object.body.gravityScale();
    const collider = object.collider as unknown as { collisionGroups?: () => number };
    this.carriedCollisionGroups = collider.collisionGroups ? collider.collisionGroups() : null;
    this.carriedActiveCollisionTypes = object.collider.activeCollisionTypes();
    object.body.setBodyType(RAPIER.RigidBodyType.KinematicPositionBased, true);
    object.body.setGravityScale(0, true);
    // Held throwables read much better if they stop behaving like world-blocking
    // kinematic obstacles while attached to the player.
    object.body.setLinvel(_setRV(_rv3A, 0, 0, 0), true);
    object.body.setAngvel(_setRV(_rv3B, 0, 0, 0), true);
    object.collider.setCollisionGroups(0);
    object.collider.setActiveCollisionTypes(0 as RAPIER.ActiveCollisionTypes);
  }

  throwCarried(
    throwDirection: THREE.Vector3,
    eventBus: EventBus,
    releasePosition?: THREE.Vector3,
    releaseRotation?: THREE.Quaternion,
  ): void {
    if (!this.carriedObject) return;
    const object = this.carriedObject;
    this.releaseCarryBody();
    object.body.enableCcd(true);
    const forward = throwDirection.clone().normalize();

    // Release from the current carry socket so throws originate from the palm,
    // then push slightly forward to avoid immediate self-overlap.
    const bodyPos = object.body.translation();
    const release = releasePosition ? releasePosition : new THREE.Vector3(bodyPos.x, bodyPos.y, bodyPos.z);
    const clearance = releasePosition ? 0.12 : 0.35;
    object.body.setTranslation(
      _setRV(
        _rv3A,
        release.x + forward.x * clearance,
        release.y + forward.y * clearance,
        release.z + forward.z * clearance,
      ),
      true,
    );
    if (releaseRotation) {
      object.body.setRotation(
        _setRQ(_rqA, releaseRotation.x, releaseRotation.y, releaseRotation.z, releaseRotation.w),
        true,
      );
    }

    // Treat throwForce as a *target throw speed* (m/s) rather than a raw impulse.
    const targetSpeed = Math.max(1.0, Math.min(object.throwForce * 2, 20));
    object.body.setLinvel(
      _setRV(_rv3A, forward.x * targetSpeed, forward.y * targetSpeed, forward.z * targetSpeed),
      true,
    );
    // Add some spin for readability.
    object.body.setAngvel(_setRV(_rv3B, forward.z * 6, 5, -forward.x * 6), true);
    eventBus.emit("interaction:throw", { direction: forward.clone(), force: targetSpeed });
  }

  dropCarried(
    playerPosition: THREE.Vector3,
    capsuleHalfHeight: number,
    cameraForward: THREE.Vector3,
    eventBus: EventBus,
  ): void {
    if (!this.carriedObject) return;
    const object = this.carriedObject;
    const forward = cameraForward.clone().setY(0).normalize();
    _carryTarget.copy(playerPosition).addScaledVector(forward, 0.8);
    _carryTarget.y += capsuleHalfHeight + 0.2;
    this.releaseCarryBody();
    object.body.setTranslation(_setRV(_rv3A, _carryTarget.x, _carryTarget.y, _carryTarget.z), true);
    object.body.setLinvel(_setRV(_rv3B, 0, 0, 0), true);
    eventBus.emit("interaction:drop", undefined);
  }

  /** Update carry position to a specific world-space target (e.g., hand bone). */
  updateCarryTarget(target: THREE.Vector3, rotation?: THREE.Quaternion): void {
    if (!this.carriedObject) return;
    // Use setNextKinematicTranslation so Rapier computes derived velocity
    // for proper collision response (not teleport via setTranslation).
    this.carriedObject.body.setNextKinematicTranslation(_setRV(_rv3A, target.x, target.y, target.z));
    if (rotation) {
      this.carriedObject.body.setNextKinematicRotation(_setRQ(_rqA, rotation.x, rotation.y, rotation.z, rotation.w));
    }
  }

  updateCarry(playerPosition: THREE.Vector3, _capsuleHalfHeight: number): void {
    if (!this.carriedObject) return;
    // Hold object at chest height (body center - small offset) not above head
    _carryTarget.set(playerPosition.x, playerPosition.y - 0.05, playerPosition.z);
    // Use only setNextKinematicTranslation so Rapier computes the correct
    // derived velocity for collision response. Mesh interpolation captures
    // the position after world.step() via postPhysicsUpdate().
    this.carriedObject.body.setNextKinematicTranslation(_setRV(_rv3A, _carryTarget.x, _carryTarget.y, _carryTarget.z));
  }

  /** Force-release any grab or carry state (used on respawn). */
  forceRelease(): void {
    this.releaseGrabBody();
    if (this.carriedObject) {
      this.releaseCarryBody();
    }
  }

  /** Restores a carried body to its original physics state and clears carry fields. */
  private releaseCarryBody(): void {
    if (!this.carriedObject) return;
    const object = this.carriedObject;
    object.body.setBodyType(this.carriedBodyType ?? RAPIER.RigidBodyType.Dynamic, true);
    object.body.setGravityScale(this.carriedGravityScale ?? 1, true);
    if (this.carriedCollisionGroups != null) {
      object.collider.setCollisionGroups(this.carriedCollisionGroups);
    }
    if (this.carriedActiveCollisionTypes != null) {
      object.collider.setActiveCollisionTypes(this.carriedActiveCollisionTypes);
    }
    this.carriedObject = null;
    this.carriedBodyType = null;
    this.carriedGravityScale = null;
    this.carriedCollisionGroups = null;
    this.carriedActiveCollisionTypes = null;
  }
}
