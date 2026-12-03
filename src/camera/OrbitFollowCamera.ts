import type { PlayerController } from "@character/PlayerController";
import { COLLISION_GROUP_PLAYER, DEFAULT_CAMERA_CONFIG } from "@core/constants";
import type { EventBus } from "@core/EventBus";
import { type SpringState, stepSpring } from "@core/spring";
import { type CameraConfig, type Disposable, type InputState, STATE, type StateId, type Updatable } from "@core/types";
import RAPIER from "@dimforge/rapier3d";
import type { FOVPunch } from "@juice/FOVPunch";
import { ScreenShake } from "@juice/ScreenShake";
import type { PhysicsWorld } from "@physics/PhysicsWorld";
import type { VehicleHandlingFeelState } from "@vehicle/VehicleController";
import * as THREE from "three";
import {
  autoRecenterYawStep,
  nearPlaneReach,
  pitchUnderRoof,
  restPitchStep,
  VerticalFraming,
} from "./platformerFraming";

// Pre-allocated temp objects
const _pivotPos = new THREE.Vector3();
const _targetPos = new THREE.Vector3();
const _toCamera = new THREE.Vector3();
const _idealDir = new THREE.Vector3();
const _spherical = new THREE.Spherical();
const _velDir = new THREE.Vector3();
const _camRight = new THREE.Vector3();
const _worldUp = new THREE.Vector3(0, 1, 0);
const _zeroVec = new THREE.Vector3();
const _portalTurn = new THREE.Quaternion();
const AIRBORNE_STATES: ReadonlySet<StateId> = new Set([STATE.jump, STATE.air, STATE.airJump]);
/** Look deltas (mouse pixels or scaled stick units) below this count as no input for auto-recenter. */
const LOOK_INPUT_EPSILON = 0.5;
/** The collision ball is this much bigger than the near plane's reach, and sized in these steps. */
const NEAR_PLANE_MARGIN = 1.15;
const COLLISION_RADIUS_STEP = 0.02;
/** Gap left between the collision ball and the surface that stopped it. */
const COLLISION_SKIN = 0.02;
/** A roof this close above the hero's centre is a crawl space: the camera goes in low behind them. */
const LOW_ROOF_HEIGHT = 1.4;
/** Camera distance inside a crawl space. */
const LOW_ROOF_DISTANCE = 2.8;
/** Room kept between the camera and the roof it is under. */
const LOW_ROOF_CLEARANCE = 0.3;
/** Room kept between the point the camera looks at and a roof over the hero. */
const LOW_ROOF_PIVOT_CLEARANCE = 0.4;
/** How far ahead of the hero a roof is looked for, so the camera is down before they go in. */
const LOW_ROOF_LOOK_AHEAD = 1.6;
/** At a run the look-ahead is this much time instead: the view needs that long to come down. */
const LOW_ROOF_LOOK_AHEAD_SECONDS = 0.6;
const _rapierUp = new RAPIER.Vector3(0, 1, 0);

/**
 * Orbit-follow camera with spring arm collision.
 * Runs in render loop for maximum responsiveness.
 */
export class OrbitFollowCamera implements Updatable, Disposable {
  private yaw = 0;
  private pitch = DEFAULT_CAMERA_CONFIG.restPitch;
  private targetYaw = 0;
  private targetPitch = DEFAULT_CAMERA_CONFIG.restPitch;
  private currentDistance = DEFAULT_CAMERA_CONFIG.distance;
  private targetDistance = DEFAULT_CAMERA_CONFIG.distance;
  private config = { ...DEFAULT_CAMERA_CONFIG };
  private defaultConfig = { ...DEFAULT_CAMERA_CONFIG };
  private baseFov: number;
  private mouseSensitivity = DEFAULT_CAMERA_CONFIG.mouseSensitivity;
  private invertY = false;
  private collisionEnabled = true;
  private pivotPosition = new THREE.Vector3();
  private readonly camFollowMult = 11;
  private readonly ropeCameraMinDistance = 4.2;
  private target: THREE.Object3D | null = null;
  private targetBody: RAPIER.RigidBody | null = null;
  private targetHeightOverride: number | null = null;
  private inputProvider: (() => InputState | null) | null = null;
  private collisionShape: RAPIER.Ball | null = null;
  private collisionShapeRadius = 0;
  /** Pivot dip after landings: a spring whose value offsets the pivot height. */
  private readonly landingDip: SpringState = { value: 0, velocity: 0 };
  private lookAheadOffset = new THREE.Vector3();
  private lateralDriftCurrent = 0;
  private verticalFraming = new VerticalFraming();
  private lookIdleTime = 0;
  /** 0..1: how far the camera has settled into its low view under a crawl-space roof. */
  private lowRoof = 0;
  private lowRoofY = 0;
  private screenShake = new ScreenShake();
  private fovPunch: FOVPunch | null = null;
  private unsubs: (() => void)[] = [];

  // Chase mode: auto-rotates yaw to face behind a vehicle's forward direction
  private chaseModeEnabled = false;

  // Speed-feel: dynamic FOV and distance offsets driven by vehicle speed
  private speedFovOffset = 0;
  private speedDistanceOffset = 0;
  private driftFovOffset = 0;
  private driftDistanceOffset = 0;
  private driftLateralTarget = 0;
  private driftLateralCurrent = 0;

  // Pre-allocated Rapier temps for castShape (avoid per-frame heap allocs).
  private _rv3Origin = new RAPIER.Vector3(0, 0, 0);
  private _rv3Dir = new RAPIER.Vector3(0, 0, 0);
  private _rQuatIdentity = new RAPIER.Quaternion(0, 0, 0, 1);

  get position(): THREE.Vector3 {
    return this.camera.position;
  }

  constructor(
    private camera: THREE.PerspectiveCamera,
    private player: PlayerController,
    private physicsWorld: PhysicsWorld,
    private eventBus: EventBus,
  ) {
    this.baseFov = this.camera.fov;
    this.unsubs.push(
      this.eventBus.on("player:landed", ({ impactSpeed }) => {
        this.landingDip.velocity -= Math.min(impactSpeed * 0.18, 1.25);
      }),
    );
    this.unsubs.push(
      this.eventBus.on("player:respawned", () => {
        this.snapToTarget();
      }),
    );
  }

  /** Process mouse deltas (called externally with raw input). */
  handleMouseInput(deltaX: number, deltaY: number): void {
    if (Math.abs(deltaX) + Math.abs(deltaY) > LOOK_INPUT_EPSILON) this.lookIdleTime = 0;
    this.targetYaw -= deltaX * this.mouseSensitivity;
    // Pitch handling with clamp from camera config
    const signedDeltaY = this.invertY ? -deltaY : deltaY;
    this.targetPitch += signedDeltaY * this.mouseSensitivity;
    this.targetPitch = Math.max(this.config.pitchMin, Math.min(this.config.pitchMax, this.targetPitch));
  }

  setMouseSensitivity(value: number): void {
    if (!Number.isFinite(value) || value <= 0) return;
    this.mouseSensitivity = value;
  }

  setInvertY(value: boolean): void {
    this.invertY = value;
  }

  setBaseFov(value: number): void {
    if (!Number.isFinite(value)) return;
    this.baseFov = value;
  }

  setCollisionEnabled(enabled: boolean): void {
    this.collisionEnabled = enabled;
  }

  getCollisionEnabled(): boolean {
    return this.collisionEnabled;
  }

  /** Add trauma to the screen shake system (0-1 range, clamped). */
  addTrauma(amount: number): void {
    this.screenShake.addTrauma(amount);
  }

  /** Attach an FOV punch spring to be applied each frame. */
  setFOVPunch(fovPunch: FOVPunch): void {
    this.fovPunch = fovPunch;
  }

  setTarget(
    object: THREE.Object3D,
    options?: { body?: RAPIER.RigidBody; heightOffset?: number; inputProvider?: () => InputState | null },
  ): void {
    this.target = object;
    this.verticalFraming.reset();
    this.targetBody = options?.body ?? null;
    this.targetHeightOverride = options?.heightOffset ?? null;
    this.inputProvider = options?.inputProvider ?? null;
  }

  snapToTarget(): void {
    const targetPos = this.target ? this.target.position : this.player.renderPosition;
    const crouchCameraOffset = this.target ? 0 : this.player.getCameraHeightOffset();
    const heightOffset = this.targetHeightOverride ?? this.config.heightOffset;
    _pivotPos.set(targetPos.x, targetPos.y + heightOffset - crouchCameraOffset, targetPos.z);
    this.pivotPosition.copy(_pivotPos);
    this.targetDistance = this.config.distance;
    this.currentDistance = this.config.distance;

    // Clear transient state so the camera doesn't smear from previous framing
    this.lookAheadOffset.set(0, 0, 0);
    this.lateralDriftCurrent = 0;
    this.landingDip.value = 0;
    this.landingDip.velocity = 0;
    this.verticalFraming.reset(targetPos.y);
    this.lookIdleTime = 0;
    this.lowRoof = 0;

    // Place camera at the exact snap position immediately
    this.yaw = this.targetYaw;
    this.pitch = this.targetPitch;
    _spherical.set(1, Math.PI / 2 - this.pitch, this.yaw);
    _idealDir.setFromSpherical(_spherical);
    this.camera.position.copy(this.pivotPosition).addScaledVector(_idealDir, this.currentDistance);
    this.camera.lookAt(this.pivotPosition);
  }

  /**
   * Follow the hero through a portal: turn the orbit by the portal's yaw change and cut to the
   * new position, so the view keeps looking the way the hero is travelling. Use this when the
   * portal also tilts the world (the camera re-frames from scratch).
   */
  applyPortalTurn(yawDelta: number): void {
    this.targetYaw += yawDelta;
    this.yaw += yawDelta;
    this.snapToTarget();
  }

  /**
   * Carry the camera through a portal whose rotation is a pure turn about world up. Every piece
   * of follow state (pivot, smoothed position, look-ahead, distance, framing anchor) moves
   * rigidly with the hero, so the first frame after the warp matches the view that was showing
   * through the ring: the transition is seamless instead of a cut.
   */
  applyPortalTransfer(transfer: (point: THREE.Vector3) => void, yawDelta: number): void {
    this.targetYaw += yawDelta;
    this.yaw += yawDelta;
    const pivotYBefore = this.pivotPosition.y;
    transfer(this.pivotPosition);
    transfer(this.camera.position);
    this.camera.quaternion.premultiply(_portalTurn.setFromAxisAngle(_worldUp, yawDelta));
    this.lookAheadOffset.applyAxisAngle(_worldUp, yawDelta);
    this.verticalFraming.shift(this.pivotPosition.y - pivotYBefore);
  }

  /** Set yaw and pitch directly (for headless screenshot capture). */
  snapToAngle(yaw: number, pitch: number): void {
    this.targetYaw = yaw;
    this.targetPitch = pitch;
    this.yaw = yaw;
    this.pitch = pitch;
  }

  /** Return the tilt to the resting view of the current config (a new target, a fresh start). */
  resetPitch(): void {
    this.targetPitch = this.config.restPitch;
    this.pitch = this.config.restPitch;
  }

  resetTarget(): void {
    this.target = null;
    this.targetBody = null;
    this.targetHeightOverride = null;
    this.inputProvider = null;
    this.verticalFraming.reset();
    // Reset vehicle camera effects
    this.chaseModeEnabled = false;
    this.speedFovOffset = 0;
    this.speedDistanceOffset = 0;
    this.driftFovOffset = 0;
    this.driftDistanceOffset = 0;
    this.driftLateralTarget = 0;
    this.driftLateralCurrent = 0;
  }

  /**
   * Enable/disable chase-camera mode.
   * When active, the camera yaw auto-rotates behind the target's forward
   * direction while still allowing mouse offsets that drift back.
   */
  setChaseMode(enabled: boolean): void {
    this.chaseModeEnabled = enabled;
  }

  /**
   * Feed the current vehicle speed ratio (0-1) so the camera can apply
   * speed-feel effects: FOV widening and distance pullback.
   */
  setVehicleSpeedRatio(ratio: number): void {
    this.speedFovOffset = ratio * 15; // up to +15° FOV at top speed
    this.speedDistanceOffset = ratio * 3; // up to +3 m pullback at top speed
  }

  setVehicleHandlingFeel(state: VehicleHandlingFeelState | null): void {
    if (!state) {
      this.driftFovOffset = 0;
      this.driftDistanceOffset = 0;
      this.driftLateralTarget = 0;
      return;
    }
    const driftAmount = Math.min(Math.max(state.driftAmount, 0), 1);
    this.driftFovOffset = driftAmount * 4.5;
    this.driftDistanceOffset = driftAmount * 0.9;
    this.driftLateralTarget = -state.slipSign * driftAmount * this.config.lateralDriftScale * 3.8;
  }

  applyCameraConfig(overrides: Partial<CameraConfig>): void {
    this.config = { ...this.config, ...overrides };
    this.targetDistance = this.config.distance;
  }

  resetCameraConfig(): void {
    this.config = { ...this.defaultConfig };
    this.targetDistance = this.config.distance;
  }

  /** Process wheel input for camera zoom. */
  handleZoomInput(mouseWheelDelta: number): void {
    if (mouseWheelDelta === 0) return;
    this.targetDistance += mouseWheelDelta * 0.002 * this.config.zoomSpeed;
    this.targetDistance = Math.max(
      this.config.zoomMinDistance,
      Math.min(this.config.zoomMaxDistance, this.targetDistance),
    );
  }

  /** Get current yaw for player movement calculations. */
  getYaw(): number {
    return this.yaw;
  }

  /** Current world-space camera forward direction. */
  getForwardDirection(target: THREE.Vector3): THREE.Vector3 {
    return this.camera.getWorldDirection(target).normalize();
  }

  /** Render-frame update — position camera with collision. */
  update(dt: number, _alpha: number): void {
    // Smooth camera rotation for a less abrupt orbit response.
    const rotationDamp = 1 - Math.exp(-this.config.rotationDamping * dt);
    this.yaw += (this.targetYaw - this.yaw) * rotationDamp;
    this.pitch += (this.targetPitch - this.pitch) * rotationDamp;

    // Chase mode: compute behind-vehicle yaw from the target's rotation and
    // smoothly drift targetYaw toward it. Mouse input still offsets yaw, but
    // it auto-returns, giving a "chase camera" feel.
    if (this.chaseModeEnabled && this.target) {
      // Extract the target's Y-axis rotation. We want the camera BEHIND the
      // vehicle, so we use the negated forward direction (behind = -forward).
      const q = this.target.quaternion;
      _velDir.set(0, 0, -1).applyQuaternion(q);
      // Negate forward to get behind direction; atan2 of behind vector gives
      // the yaw that places the camera orbit point behind the vehicle.
      const behindYaw = Math.atan2(-_velDir.x, -_velDir.z);
      // Smoothly drift targetYaw toward behindYaw along the shortest arc
      const twoPi = Math.PI * 2;
      const delta = ((((behindYaw - this.targetYaw) % twoPi) + Math.PI * 3) % twoPi) - Math.PI;
      const chaseT = 1 - Math.exp(-3 * dt);
      this.targetYaw += delta * chaseT;
    }

    // Pivot at player head height — clamp to ceiling if in tight tunnel.
    const targetPos = this.target ? this.target.position : this.player.renderPosition;
    const crouchCameraOffset = this.target ? 0 : this.player.getCameraHeightOffset();
    let heightOffset = this.targetHeightOverride ?? this.config.heightOffset;
    // Platformer framing: hold the last ground height through ordinary jumps.
    const airborne = !this.target && AIRBORNE_STATES.has(this.player.fsm.current);
    const framedY = this.target ? targetPos.y : this.verticalFraming.update(targetPos.y, airborne, dt);
    let ceilingCapY = Number.POSITIVE_INFINITY;

    // Ceiling probe: check if there's geometry above the ideal pivot.
    // If so, lower the pivot to stay below it (prevents camera fighting ceiling).
    if (!this.target) {
      const probeY = targetPos.y + heightOffset - crouchCameraOffset;
      const ceilingClearance = LOW_ROOF_PIVOT_CLEARANCE; // stay this far below ceiling
      this._rv3Origin.x = targetPos.x;
      this._rv3Origin.y = targetPos.y + 0.2; // probe from just above player center
      this._rv3Origin.z = targetPos.z;
      const upDir = { x: 0, y: 1, z: 0 } as RAPIER.Vector3;
      const ceilingHit = this.physicsWorld.castRay(
        this._rv3Origin,
        upDir,
        heightOffset + 1,
        undefined,
        this.player.body,
      );
      if (ceilingHit) {
        const ceilingY = targetPos.y + 0.2 + ceilingHit.timeOfImpact;
        const maxPivotY = ceilingY - ceilingClearance;
        const idealPivotY = probeY;
        if (idealPivotY > maxPivotY) {
          // Reduce height offset so pivot stays below ceiling
          heightOffset = maxPivotY - targetPos.y + crouchCameraOffset;
          heightOffset = Math.max(0.3, heightOffset); // never go below player center
          ceilingCapY = targetPos.y + heightOffset - crouchCameraOffset;
        }
      }
    }

    this.updateLowRoof(targetPos, dt);

    let pivotY = Math.min(framedY + heightOffset - crouchCameraOffset, ceilingCapY);
    // On the way out of a crawl space the camera is still inside it: keep looking in under the roof.
    if (this.lowRoof > 0.001) {
      const underRoofY = Math.max(targetPos.y + 0.1, this.lowRoofY - LOW_ROOF_PIVOT_CLEARANCE);
      pivotY = Math.min(pivotY, pivotY + (underRoofY - pivotY) * this.lowRoof);
    }
    _pivotPos.set(targetPos.x, pivotY, targetPos.z);
    // Landing dip: a near-critically damped spring drives the pivot back to neutral.
    stepSpring(this.landingDip, 150, 22, dt);
    _pivotPos.y += this.landingDip.value;

    // Velocity-aware camera: look-ahead + lateral drift
    const body = this.targetBody ?? this.player.body;
    const lv = body.linvel();
    const planarSpeed = Math.hypot(lv.x, lv.z);
    const speedNorm = Math.min(planarSpeed / 14, 1);

    // Auto-recenter: drift behind the direction of travel once the player stops steering.
    this.lookIdleTime += dt;
    if (this.config.autoRecenter && !this.target && !this.player.isRopeAttached) {
      const behindYaw = Math.atan2(-lv.x, -lv.z);
      this.targetYaw += autoRecenterYawStep(this.targetYaw, behindYaw, planarSpeed, this.lookIdleTime, dt);
    }
    // Tilt eases back to the raised resting view the same way, on foot and behind a vehicle.
    if ((this.config.autoRecenter && !this.player.isRopeAttached) || this.chaseModeEnabled) {
      this.targetPitch += restPitchStep(this.targetPitch, this.config.restPitch, planarSpeed, this.lookIdleTime, dt);
    }

    // Look-ahead: offset pivot along velocity direction
    if (planarSpeed > 0.5) {
      _velDir.set(lv.x, 0, lv.z).normalize();
      const aheadAmount = speedNorm * this.config.lookAhead;
      _velDir.multiplyScalar(aheadAmount);
      this.lookAheadOffset.lerp(_velDir, 1 - Math.exp(-4 * dt));
    } else {
      this.lookAheadOffset.lerp(_zeroVec, 1 - Math.exp(-6 * dt));
    }
    _pivotPos.add(this.lookAheadOffset);

    // Lateral drift: shift pivot when strafing
    const inputForDrift = this.target ? this.inputProvider?.() : this.player.lastInputSnapshot;
    if (inputForDrift) {
      const drift = inputForDrift.moveX * this.config.lateralDriftScale;
      this.lateralDriftCurrent = THREE.MathUtils.damp(this.lateralDriftCurrent, drift, 5, dt);
      _camRight.set(1, 0, 0).applyAxisAngle(_worldUp, this.yaw);
      _pivotPos.addScaledVector(_camRight, this.lateralDriftCurrent);
    }
    this.driftLateralCurrent = THREE.MathUtils.damp(this.driftLateralCurrent, this.driftLateralTarget, 4.5, dt);
    if (Math.abs(this.driftLateralCurrent) > 0.0001) {
      _camRight.set(1, 0, 0).applyAxisAngle(_worldUp, this.yaw);
      _pivotPos.addScaledVector(_camRight, this.driftLateralCurrent);
    }

    if (this.pivotPosition.lengthSq() < 0.0001) {
      this.pivotPosition.copy(_pivotPos);
    } else {
      const pivotDamp = 1 - Math.exp(-this.camFollowMult * dt);
      this.pivotPosition.lerp(_pivotPos, pivotDamp);
    }

    const ropeAttached = this.target ? false : this.player.isRopeAttached;
    let desiredDistance = ropeAttached
      ? Math.max(this.targetDistance, this.ropeCameraMinDistance)
      : this.targetDistance + this.speedDistanceOffset + this.driftDistanceOffset;

    // Under a crawl-space roof the camera comes in close and level, so it fits beneath it.
    let pitch = this.pitch;
    if (this.lowRoof > 0.001) {
      const lowDistance = Math.min(desiredDistance, LOW_ROOF_DISTANCE);
      const fit = pitchUnderRoof(this.pivotPosition.y, this.lowRoofY, lowDistance, LOW_ROOF_CLEARANCE);
      pitch += (Math.min(pitch, fit) - pitch) * this.lowRoof;
      desiredDistance += (lowDistance - desiredDistance) * this.lowRoof;
    }

    // Compute ideal camera direction (unit vector)
    _spherical.set(1, Math.PI / 2 - pitch, this.yaw);
    _idealDir.setFromSpherical(_spherical);
    // Self-clip floor: prevent camera from entering the player capsule.
    const selfClipMin = 0.3 + this.config.spherecastRadius + 0.15;
    desiredDistance = Math.max(selfClipMin, desiredDistance);

    // Smooth camera distance with frame-rate independent exponential smoothing.
    const contractionSpeed = 12;
    const expansionSpeed = ropeAttached ? 11.5 : 4; // slower return (faster when rope attached)
    const speed = this.currentDistance > desiredDistance ? contractionSpeed : expansionSpeed;
    this.currentDistance += (desiredDistance - this.currentDistance) * (1 - Math.exp(-speed * dt));
    this.currentDistance = Math.max(this.config.zoomMinDistance, this.currentDistance);

    // Build desired world-space camera position from pivot + distance
    _targetPos.copy(this.pivotPosition).addScaledVector(_idealDir, this.currentDistance);

    const positionDamp = 1 - Math.exp(-this.config.positionDamping * dt);
    this.camera.position.lerp(_targetPos, positionDamp);
    if (this.collisionEnabled) this.resolveObstruction(ropeAttached);

    const input = this.target ? (this.inputProvider?.() ?? null) : this.player.lastInputSnapshot;
    const sprinting = !!input && input.sprint && (input.forward || input.backward || input.left || input.right);
    const speedFov = speedNorm * speedNorm * this.config.speedFovBoost;
    const sprintFov = sprinting ? this.config.sprintFovBoost : 0;
    const locomotionFov = Math.min(12, speedFov + sprintFov);
    const punchFov = this.fovPunch?.update(dt) ?? 0;
    const targetFov = this.baseFov + locomotionFov + this.speedFovOffset + this.driftFovOffset + punchFov;
    const fovDamp = 1 - Math.exp(-this.config.fovDamping * dt);
    let nextFov = this.camera.fov + (targetFov - this.camera.fov) * fovDamp;
    // Avoid endless subpixel projection jitter from asymptotic damping convergence.
    if (Math.abs(targetFov - nextFov) < 0.0001) {
      nextFov = targetFov;
    }
    if (Math.abs(nextFov - this.camera.fov) > 0.00001) {
      this.camera.fov = nextFov;
      this.camera.updateProjectionMatrix();
    }

    this.camera.lookAt(this.pivotPosition);

    // Apply screen shake offsets after final camera positioning
    const shake = this.screenShake.update(dt);
    if (shake.offsetX !== 0 || shake.offsetY !== 0 || shake.offsetZ !== 0) {
      this.camera.position.x += shake.offsetX;
      this.camera.position.y += shake.offsetY;
      this.camera.position.z += shake.offsetZ;
      this.camera.rotateX(shake.rotX);
      this.camera.rotateY(shake.rotY);
      this.camera.rotateZ(shake.rotZ);
    }
  }

  /**
   * Find a crawl-space roof the view has to fit under: one over the hero, one just ahead of them
   * (so the camera is already down when they go in), or one still over the camera on the way out
   * (so it does not rise into the roof it is leaving).
   */
  private updateLowRoof(targetPos: THREE.Vector3, dt: number): void {
    let roofY = Number.POSITIVE_INFINITY;
    if (!this.target) {
      const limit = targetPos.y + LOW_ROOF_HEIGHT;
      const solid = (collider: RAPIER.Collider): boolean => !collider.isSensor();
      const probe = (x: number, y: number, z: number): void => {
        this._rv3Origin.x = x;
        this._rv3Origin.y = y;
        this._rv3Origin.z = z;
        const hit = this.physicsWorld.castRay(this._rv3Origin, _rapierUp, limit - y, undefined, body, solid);
        // A ray that starts inside something has found a wall, not a roof.
        if (hit && hit.timeOfImpact > 0.05) roofY = Math.min(roofY, y + hit.timeOfImpact);
      };
      const body = this.player.body;
      const chestY = targetPos.y + 0.2;
      probe(targetPos.x, chestY, targetPos.z);
      const lv = body.linvel();
      const speed = Math.hypot(lv.x, lv.z);
      if (speed > 0.3) {
        // Only a roof the hero can walk under counts: a ramp ahead has an underside too, but
        // the way to it at chest height is blocked by the ramp itself.
        const reach = Math.max(LOW_ROOF_LOOK_AHEAD, speed * LOW_ROOF_LOOK_AHEAD_SECONDS);
        this._rv3Origin.x = targetPos.x;
        this._rv3Origin.y = chestY;
        this._rv3Origin.z = targetPos.z;
        this._rv3Dir.x = lv.x / speed;
        this._rv3Dir.y = 0;
        this._rv3Dir.z = lv.z / speed;
        if (!this.physicsWorld.castRay(this._rv3Origin, this._rv3Dir, reach, undefined, body, solid)) {
          probe(targetPos.x + this._rv3Dir.x * reach, chestY, targetPos.z + this._rv3Dir.z * reach);
        }
      }
      if (this.lowRoof > 0.01 && this.camera.position.y < limit) {
        probe(this.camera.position.x, this.camera.position.y, this.camera.position.z);
      }
    }
    const under = Number.isFinite(roofY);
    if (under) this.lowRoofY = roofY;
    // Down fast, so a late crouch does not leave the view on the wrong side of the roof; up gently.
    this.lowRoof = THREE.MathUtils.damp(this.lowRoof, under ? 1 : 0, under ? 20 : 4, dt);
  }

  /**
   * The last word on where the camera sits. A ball is swept from the pivot to the camera's actual,
   * smoothed position and stopped at the first surface, every frame: follow lag, a fast orbit or a
   * fast target can no longer leave the view inside geometry for the frames smoothing takes to catch
   * up. The arm then eases back out from wherever it was stopped.
   */
  private resolveObstruction(ropeAttached: boolean): void {
    _toCamera.subVectors(this.camera.position, this.pivotPosition);
    const length = _toCamera.length();
    if (length < 0.0001) return;
    _toCamera.divideScalar(length);
    this._rv3Origin.x = this.pivotPosition.x;
    this._rv3Origin.y = this.pivotPosition.y;
    this._rv3Origin.z = this.pivotPosition.z;
    this._rv3Dir.x = _toCamera.x;
    this._rv3Dir.y = _toCamera.y;
    this._rv3Dir.z = _toCamera.z;
    const carriedBody = this.target ? null : this.player.carriedBody;
    const hit = this.physicsWorld.castShape(
      this._rv3Origin,
      this._rQuatIdentity,
      this._rv3Dir,
      this.getCollisionShape(),
      0, // targetDistance
      length, // maxToi (direction is unit vector)
      undefined,
      this.targetBody ?? this.player.body,
      COLLISION_GROUP_PLAYER,
      (c) => {
        if (c.isSensor()) return false;
        if (carriedBody && c.parent() === carriedBody) return false;
        // On a rope the rope itself (and anything else that moves) must not shove the view around.
        if (ropeAttached && !c.parent()?.isFixed()) return false;
        return true;
      },
    );
    if (!hit) return;
    const clear = Math.max(0, hit.time_of_impact - COLLISION_SKIN);
    this.camera.position.copy(this.pivotPosition).addScaledVector(_toCamera, clear);
    this.currentDistance = Math.min(this.currentDistance, Math.max(this.config.zoomMinDistance, clear));
  }

  /** A ball big enough that no surface it rests against can reach the near plane. */
  private getCollisionShape(): RAPIER.Ball {
    const reach = nearPlaneReach(this.camera.near, this.camera.fov, this.camera.aspect) * NEAR_PLANE_MARGIN;
    const r = Math.max(this.config.spherecastRadius, Math.ceil(reach / COLLISION_RADIUS_STEP) * COLLISION_RADIUS_STEP);
    if (!this.collisionShape || Math.abs(this.collisionShapeRadius - r) > 0.0001) {
      this.collisionShapeRadius = r;
      this.collisionShape = new RAPIER.Ball(r);
    }
    return this.collisionShape;
  }

  dispose(): void {
    for (const unsub of this.unsubs) unsub();
    this.unsubs.length = 0;
  }
}
