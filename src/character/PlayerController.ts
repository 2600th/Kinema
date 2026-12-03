import {
  DEFAULT_PLAYER_CONFIG,
  GRAB_CAMERA_CONFIG,
  LADDER_HUG,
  PLAYER_DOMINANCE_GROUP,
  ROPE_GRIP_ABOVE_CENTER,
  ROPE_HANG_BACK,
} from "@core/constants";
import type { EventBus } from "@core/EventBus";
import {
  type Disposable,
  type FixedUpdatable,
  type InputState,
  type LadderZone,
  type PostPhysicsUpdatable,
  type SpawnPointData,
  STATE,
  type Updatable,
} from "@core/types";
import RAPIER from "@dimforge/rapier3d";
import { DropShadow } from "@juice/DropShadow";
import { SquashStretch } from "@juice/SquashStretch";
import type { AssetLoader } from "@level/AssetLoader";
import { ColliderFactory } from "@physics/ColliderFactory";
import type { PhysicsWorld } from "@physics/PhysicsWorld";
import * as THREE from "three";
import type { AnimationController } from "./animation/AnimationController";
import { createAnimatedCharacter } from "./animation/CharacterFactory";
import { type CharacterModel, FEET_OFFSET_Y } from "./animation/CharacterModel";
import { PLAYER_PROFILE } from "./animation/profiles";
import { baseMoodFor } from "./animation/robotFace";
import { CharacterFSM } from "./CharacterFSM";
import { CharacterMotor, GROUND_PROBE_RADIUS, type GroundInfo } from "./CharacterMotor";
import { type CarryableObject, GrabCarryController } from "./GrabCarryController";
import { AirMode } from "./modes/AirMode";
import type { CharacterMode, PlayerContext } from "./modes/CharacterMode";
import { GroundedMode } from "./modes/GroundedMode";
import { findLadder, LadderMode } from "./modes/LadderMode";
import { RopeMode } from "./modes/RopeMode";
import { refreshPlayerGroundState, resolveStableGroundedState } from "./playerGrounding";
import { computeRunLean } from "./runLean";

const _forward = new THREE.Vector3();
const _right = new THREE.Vector3();
const _desiredMove = new THREE.Vector3();
const _currentPos = new THREE.Vector3();
const _currentVel = new THREE.Vector3();
const _movingObjectVelocity = new THREE.Vector3();
const _carryForward = new THREE.Vector3();
const _carryRight = new THREE.Vector3();
const _carryTargetPos = new THREE.Vector3();
const _grabPlayerVel = new THREE.Vector3();
const _ropeJumpPos = new THREE.Vector3();
/** How long a rope launch keeps its momentum against air braking (s). */
const ROPE_LAUNCH_CARRY_TIME = 1.4;
/** Seconds a knock-back shove keeps its sideways speed before air control reins it in. */
const KNOCKBACK_CARRY_TIME = 0.22;
/** How long the victory dance runs if the player leaves the hero alone. */
const CELEBRATE_SECONDS = 6;
/** Left standing this long, the hero starts to fidget. */
const IDLE_FIDGET_AFTER = 7;
const IDLE_FIDGET_SECONDS = 3.2;
const _armReachTarget = new THREE.Vector3();
const _grabScrapePos = new THREE.Vector3();
const _carryHandPos = new THREE.Vector3();
const _worldUp = new THREE.Vector3(0, 1, 0);
const _cameraAimOrigin = new THREE.Vector3();
const _cameraAimDirection = new THREE.Vector3();
const _throwAimPoint = new THREE.Vector3();
const _throwDirection = new THREE.Vector3();
const _carryTargetRot = new THREE.Quaternion();
const _carryHandRot = new THREE.Quaternion();
const _capsuleBaseColor = new THREE.Color(0x3388ff);
const _capsuleDamageColor = new THREE.Color(0xff6ea8);
const _capsuleWorkColor = new THREE.Color();

/** Default GroundInfo used before the first motor query. */
const NULL_GROUND_INFO: GroundInfo = {
  closeToGround: false,
  movementGrounded: false,
  effectivelyGrounded: false,
  canJump: false,
  isGrounded: false,
  slopeAngle: 0,
  slopeNormal: new THREE.Vector3(0, 1, 0),
  standingSlopeAllowed: true,
  groundBody: null,
  floatingRayHit: null,
  groundedGrace: 0,
  standingForcePoint: new THREE.Vector3(),
};

/**
 * Dynamic rigidbody player controller with floating and impulse movement.
 * Acts as a thin orchestrator — locomotion logic lives in CharacterMode implementations.
 */
export class PlayerController implements FixedUpdatable, PostPhysicsUpdatable, Updatable, Disposable {
  public readonly body: RAPIER.RigidBody;
  public readonly collider: RAPIER.Collider;
  public readonly mesh: THREE.Group;
  public readonly fsm: CharacterFSM;
  public readonly motor: CharacterMotor;
  public readonly grabCarry: GrabCarryController;
  public readonly config = DEFAULT_PLAYER_CONFIG;

  public verticalVelocity = 0;
  public isGrounded = false;
  public cameraYaw = 0;

  private prevPosition = new THREE.Vector3();
  private currPosition = new THREE.Vector3();
  private lastInput: InputState | null = null;
  /** Time left on a pose that overrides the state machine (victory dance, idle fidget). */
  private celebrateRemaining = 0;
  private idleSeconds = 0;
  private idleFidgetIndex = 0;

  private canJump = false;
  private stableGrounded = false;
  private justGrounded = false;
  private jumpActive = false;
  private launchCarryRemaining = 0;
  public prevVerticalVelocity = 0;
  private jumpBufferRemaining = 0;
  private remainingAirJumps = this.config.maxAirJumps;
  private isOnMovingObject = false;
  private floatingDistance = this.config.capsuleRadius + this.config.floatHeight;
  private standingCapsuleHalfHeight = this.config.capsuleHalfHeight;
  private crouchedCapsuleHalfHeight = Math.max(0.16, this.config.capsuleHalfHeight - this.config.crouchHeightOffset);
  private currentCapsuleHalfHeight = this.config.capsuleHalfHeight;
  private actualSlopeAngle = 0;
  private active = true;
  private currentGroundBody: RAPIER.RigidBody | null = null;
  private ladderZones: readonly LadderZone[] = [];
  private onLadder = false;
  private ropeAttached = false;
  /** Set when a rope jump-off already used this step's jump press. */
  private ropeReleasedThisStep = false;
  private isCrouched = false;
  private crouchReleaseGraceSeconds = 0.18;
  private crouchReleaseGraceRemaining = 0;
  private crouchVisual = 0;
  /** Smoothed ground-probe distance, so the model's soles follow the ground the probe found. */
  private groundProbeDistance = 0;
  private respawnPoint: SpawnPointData | null = null;
  private cachedHorizontalSpeed = 0;
  private interactSuppressFrames = 0;
  private groundInfo: GroundInfo = NULL_GROUND_INFO;
  private stableGroundGraceRemaining = 0;
  private readonly cachedCarrySocketPos = new THREE.Vector3();
  private readonly cachedCarrySocketRot = new THREE.Quaternion();
  private readonly cameraAimOrigin = new THREE.Vector3(0, 0, 0);
  private readonly cameraAimDirection = new THREE.Vector3(0, 0, -1);
  private hasCarrySocket = false;

  // -- Mode system --
  private readonly modes: Map<string, CharacterMode>;
  private currentMode: CharacterMode;

  get lastInputSnapshot(): InputState | null {
    return this.lastInput;
  }

  get isActive(): boolean {
    return this.active;
  }

  get crouching(): boolean {
    return this.isCrouched;
  }

  get isRopeAttached(): boolean {
    return this.ropeAttached;
  }

  getCameraHeightOffset(): number {
    return 0.55 * this.crouchVisual;
  }

  /** Check if the current one-shot animation clip has finished playing. */
  isAnimationFinished(): boolean {
    return this.animator?.isClipFinished() ?? false;
  }

  private colliderFactory: ColliderFactory;
  private characterModel: CharacterModel | null = null;
  private animator: AnimationController | null = null;
  private readonly squashStretch = new SquashStretch();
  /** Facing turn rate over the last fixed step (rad/s) and the yaw it was measured from. */
  private turnRate = 0;
  private turnRateBaseYaw = 0;
  private runLean = 0;
  /** Eased 0..ROPE_HANG_BACK: how far the model sits behind a rope it is holding. */
  private ropeHangBack = 0;
  private grabScrapeTimer = 0;
  private readonly dropShadow = new DropShadow();
  private readonly shadowRayOrigin = new THREE.Vector3();
  private readonly shadowHitPoint = new THREE.Vector3();
  private readonly shadowHitNormal = new THREE.Vector3();
  private readonly shadowRayFilter = (c: RAPIER.Collider) => !c.isSensor();
  private readonly capsuleMesh: THREE.Mesh;
  private pendingThrow = false;
  private damagePulse = 0;
  private damageBlinkActive = false;
  private damageBlinkTime = 0;
  private spikeDamageClipName: string | null = null;

  constructor(
    private physicsWorld: PhysicsWorld,
    private scene: THREE.Scene,
    private eventBus: EventBus,
    private assetLoader: AssetLoader,
  ) {
    this.colliderFactory = new ColliderFactory(physicsWorld);

    const { body, collider } = this.colliderFactory.createCapsuleBody(
      new THREE.Vector3(0, 5, 0),
      this.config.capsuleHalfHeight,
      this.config.capsuleRadius,
    );
    this.body = body;
    this.collider = collider;
    this.body.userData = { kind: "player" };
    this.body.setAdditionalMass(this.config.mass, true);
    this.body.setDominanceGroup(PLAYER_DOMINANCE_GROUP);
    this.body.setEnabledRotations(false, false, false, true);
    this.body.setLinearDamping(0);
    this.body.setAngularDamping(0);
    this.body.setGravityScale(1, true);
    this.body.enableCcd(true);

    this.mesh = new THREE.Group();
    this.mesh.name = "PlayerVisual";
    this.scene.add(this.mesh);
    this.scene.add(this.dropShadow.mesh);

    const capsuleGeom = new THREE.CapsuleGeometry(this.config.capsuleRadius, this.config.capsuleHalfHeight * 2, 8, 16);
    const capsuleMat = new THREE.MeshStandardMaterial({ color: 0x3388ff });
    this.capsuleMesh = new THREE.Mesh(capsuleGeom, capsuleMat);
    this.capsuleMesh.name = "PlayerCapsule";
    this.capsuleMesh.castShadow = true;
    this.capsuleMesh.receiveShadow = true;
    this.mesh.add(this.capsuleMesh);

    this.motor = new CharacterMotor();
    this.grabCarry = new GrabCarryController();
    this.fsm = new CharacterFSM(this, this.eventBus);

    // Register all locomotion modes
    const groundedMode = new GroundedMode();
    this.modes = new Map<string, CharacterMode>([
      ["grounded", groundedMode],
      ["air", new AirMode()],
      ["ladder", new LadderMode()],
      ["rope", new RopeMode()],
    ]);
    this.currentMode = groundedMode;

    void this.initCharacter();

    this.eventBus.on("player:dying", () => {
      if (this.animator) {
        this.animator.playOneShot(PLAYER_PROFILE.deathClip ?? "Death01");
      }
    });
    this.eventBus.on("player:damaged", ({ reason }) => {
      this.damagePulse = 1;
      this.characterModel?.face?.mood.flash("hurt", 0.9);
      if (reason !== "fall" && this.spikeDamageClipName && this.animator) {
        this.animator.playOneShot(this.spikeDamageClipName, 0.08);
      }
    });
    this.eventBus.on("player:invulnerabilityChanged", ({ active, reason }) => {
      this.damageBlinkActive = active && reason !== "fall";
      this.damageBlinkTime = 0;
      if (!this.damageBlinkActive) {
        this.applyDamageVisual(this.damagePulse);
      }
    });
    // Face reactions: brief expressions over whatever the hero's activity already shows.
    this.eventBus.on("collectible:collected", () => this.characterModel?.face?.mood.flash("happy", 0.7));
    this.eventBus.on("player:healed", () => this.characterModel?.face?.mood.flash("happy", 1.2));
    this.eventBus.on("checkpoint:activated", () => this.characterModel?.face?.mood.flash("happy", 1.2));
    this.eventBus.on("objective:completed", () => this.characterModel?.face?.mood.flash("happy", 1.6));
    this.eventBus.on("creature:stomped", () => this.characterModel?.face?.mood.flash("happy", 0.6));
    this.eventBus.on("player:jumped", ({ airJump }) => {
      this.squashStretch.impulse(airJump ? 2.4 : 3.2);
    });
    this.eventBus.on("level:cleared", () => {
      this.celebrateRemaining = CELEBRATE_SECONDS;
      this.characterModel?.face?.mood.flash("happy", CELEBRATE_SECONDS);
      if (PLAYER_PROFILE.celebrateClip) this.animator?.playLoopOverride(PLAYER_PROFILE.celebrateClip);
    });
    this.eventBus.on("player:landed", ({ impactSpeed }) => {
      if (impactSpeed > 1) this.squashStretch.impulse(-Math.min(impactSpeed * 0.75, 5.5));
      if (impactSpeed > 7) this.characterModel?.face?.mood.flash("squint", 0.32);
    });
    this.eventBus.on("player:respawned", () => {
      this.damagePulse = 0;
      this.damageBlinkActive = false;
      this.damageBlinkTime = 0;
      this.applyDamageVisual(0);
    });

    const pos = this.body.translation();
    this.currPosition.set(pos.x, pos.y, pos.z);
    this.prevPosition.copy(this.currPosition);
  }

  /**
   * How far to raise the model so its soles meet the ground. The capsule settles at different
   * heights standing and crouched, and its centre jumps when the collider is resized, so the
   * offset comes from the ground probe itself: the resize term applies at once (it cancels the
   * jump exactly) and the probe distance is smoothed so steps do not pop the model.
   */
  private updateGroundContactLift(dt: number): number {
    const hit = this.groundInfo.floatingRayHit;
    if (this.isGrounded && hit) {
      const distance = Math.min(Math.max(hit.time_of_impact, 0), 0.4);
      this.groundProbeDistance += (distance - this.groundProbeDistance) * (1 - Math.exp(-20 * dt));
    }
    const restGap = -FEET_OFFSET_Y - this.standingCapsuleHalfHeight - GROUND_PROBE_RADIUS;
    return this.standingCapsuleHalfHeight - this.currentCapsuleHalfHeight + restGap - this.groundProbeDistance;
  }

  private async initCharacter(): Promise<void> {
    try {
      const { model, animator } = await createAnimatedCharacter(PLAYER_PROFILE, this.mesh, this.assetLoader);
      this.characterModel = model;
      this.animator = animator;
      this.spikeDamageClipName =
        PLAYER_PROFILE.spikeDamageClipCandidates?.find((clipName) => model.clips.has(clipName)) ?? null;
      this.animator.setEventListener({
        onFootstep: () => this.eventBus.emit("animation:footstep", undefined),
        onActionEvent: (clip, event) => {
          this.eventBus.emit("animation:event", { clip, event });
          if (clip === "OverhandThrow" && event === "release") {
            this.executePendingThrow();
          }
        },
      });
    } catch (err) {
      console.warn("[PlayerController] Character load failed, using capsule fallback:", err);
      this.spikeDamageClipName = null;
    }
  }

  spawn(spawn: SpawnPointData): void {
    const p = spawn.position;
    this.body.setTranslation(new RAPIER.Vector3(p.x, p.y, p.z), true);
    this.body.setLinvel(new RAPIER.Vector3(0, 0, 0), true);
    this.body.setAngvel(new RAPIER.Vector3(0, 0, 0), true);

    const pos = this.body.translation();
    this.currPosition.set(pos.x, pos.y, pos.z);
    this.prevPosition.copy(this.currPosition);
    this.mesh.position.copy(this.currPosition);
    if (spawn.rotation) {
      this.mesh.rotation.y = spawn.rotation.y;
    }
    this.turnRateBaseYaw = this.mesh.rotation.y;
    this.turnRate = 0;
    this.runLean = 0;
    this.ropeHangBack = 0;

    this.verticalVelocity = 0;
    this.prevVerticalVelocity = 0;
    this.isGrounded = false;
    this.stableGrounded = false;
    this.justGrounded = false;
    this.canJump = false;
    this.jumpActive = false;
    this.actualSlopeAngle = 0;
    this.stableGroundGraceRemaining = 0;
    this.motor.reset();
    this.motor.setGravityScale(this.body, 1);
    _movingObjectVelocity.set(0, 0, 0);
    this.currentGroundBody = null;
    this.onLadder = false;
    this.jumpBufferRemaining = 0;
    this.remainingAirJumps = this.config.maxAirJumps;
    this.ropeAttached = false;
    this.isCrouched = false;
    this.crouchReleaseGraceRemaining = 0;
    this.crouchVisual = 0;
    this.mesh.scale.set(1, 1, 1);
    this.characterModel?.setVisualLift(0);
    this.squashStretch.reset();
    this.characterModel?.setSquashStretch(0);
    this.applyDamageVisual(0);
    this.currentCapsuleHalfHeight = this.standingCapsuleHalfHeight;
    this.collider.setHalfHeight(this.standingCapsuleHalfHeight);
    const resetMode = this.modes.get("grounded");
    if (resetMode) this.currentMode = resetMode;
    // Reset carry/grab state and pending throw
    this.grabCarry.forceRelease();
    this.pendingThrow = false;
    this.fsm.requestState(STATE.idle);
    this.eventBus.emit("camera:resetConfig", undefined);
    // Reset animation one-shot override (e.g., death) so FSM animations resume
    this.animator?.resetOneShot();
    this.celebrateRemaining = 0;
    this.idleSeconds = 0;
    this.respawnPoint = {
      position: spawn.position.clone(),
      rotation: spawn.rotation?.clone(),
    };
  }

  /** Build a mutable PlayerContext snapshot from controller state. */
  private buildContext(): PlayerContext {
    return {
      body: this.body,
      collider: this.collider,
      mesh: this.mesh,
      config: this.config,
      motor: this.motor,
      grabCarry: this.grabCarry,
      fsm: this.fsm,
      eventBus: this.eventBus,
      physicsWorld: this.physicsWorld,

      cameraYaw: this.cameraYaw,
      verticalVelocity: this.verticalVelocity,
      prevVerticalVelocity: this.prevVerticalVelocity,
      jumpActive: this.jumpActive,
      launchCarryRemaining: this.launchCarryRemaining,
      jumpBufferRemaining: this.jumpBufferRemaining,
      remainingAirJumps: this.remainingAirJumps,
      isCrouched: this.isCrouched,
      isGrounded: this.isGrounded,
      stableGrounded: this.stableGrounded,
      justGrounded: this.justGrounded,
      canJump: this.canJump,
      groundInfo: this.groundInfo,
      isOnMovingObject: this.isOnMovingObject,
      currentGroundBody: this.currentGroundBody,

      currentCapsuleHalfHeight: this.currentCapsuleHalfHeight,
      standingCapsuleHalfHeight: this.standingCapsuleHalfHeight,
      crouchedCapsuleHalfHeight: this.crouchedCapsuleHalfHeight,
      floatingDistance: this.floatingDistance,
      actualSlopeAngle: this.actualSlopeAngle,

      crouchReleaseGraceRemaining: this.crouchReleaseGraceRemaining,
      crouchReleaseGraceSeconds: this.crouchReleaseGraceSeconds,
      crouchVisual: this.crouchVisual,

      currentPos: _currentPos,
      currentVel: _currentVel,
      currPosition: this.currPosition,
      prevPosition: this.prevPosition,
      groundPosition: this.groundPosition,

      movingObjectVelocity: _movingObjectVelocity,

      onLadder: this.onLadder,
      ladderZones: this.ladderZones,
      ropeAttached: this.ropeAttached,

      computeMovementDirection: (input: InputState) => this.computeMovementDirection(input),
      lastInput: this.lastInput,
    };
  }

  /** Sync mutable context fields back into the controller after a mode tick. */
  private syncFromContext(ctx: PlayerContext): void {
    this.cameraYaw = ctx.cameraYaw;
    this.verticalVelocity = ctx.verticalVelocity;
    this.prevVerticalVelocity = ctx.prevVerticalVelocity;
    this.jumpActive = ctx.jumpActive;
    this.launchCarryRemaining = ctx.launchCarryRemaining;
    this.jumpBufferRemaining = ctx.jumpBufferRemaining;
    this.remainingAirJumps = ctx.remainingAirJumps;
    this.isCrouched = ctx.isCrouched;
    this.isGrounded = ctx.isGrounded;
    this.stableGrounded = ctx.stableGrounded;
    this.justGrounded = ctx.justGrounded;
    this.canJump = ctx.canJump;
    this.groundInfo = ctx.groundInfo;
    this.isOnMovingObject = ctx.isOnMovingObject;
    this.currentGroundBody = ctx.currentGroundBody;
    this.currentCapsuleHalfHeight = ctx.currentCapsuleHalfHeight;
    this.floatingDistance = ctx.floatingDistance;
    this.actualSlopeAngle = ctx.actualSlopeAngle;
    this.crouchReleaseGraceRemaining = ctx.crouchReleaseGraceRemaining;
    this.crouchVisual = ctx.crouchVisual;
    this.onLadder = ctx.onLadder;
    this.ropeAttached = ctx.ropeAttached;
  }

  /** Neutral input state used when no real input is available (pre-pointer-lock). */
  private static readonly NEUTRAL_INPUT: InputState = {
    forward: false,
    backward: false,
    left: false,
    right: false,
    crouch: false,
    crouchPressed: false,
    jump: false,
    jumpPressed: false,
    interact: false,
    interactPressed: false,
    primary: false,
    primaryPressed: false,
    altitudeUp: false,
    altitudeDown: false,
    vehicleVertical: 0,
    moveX: 0,
    moveY: 0,
    sprint: false,
    mouseDeltaX: 0,
    mouseDeltaY: 0,
    mouseWheelDelta: 0,
  };

  fixedUpdate(dt: number): void {
    if (!this.active) return;
    // Use neutral input if no real input available yet (before pointer lock).
    // This ensures gravity and physics still apply so the player lands on the ground.
    let input = this.lastInput ?? PlayerController.NEUTRAL_INPUT;

    // -- Interact suppression (vehicle exit) --
    if (this.interactSuppressFrames > 0) {
      this.interactSuppressFrames--;
      if (input.interactPressed) {
        input = { ...input, interactPressed: false };
      }
    }

    // -- Grab/carry input consumption --
    let consumeInteractPressed = false;
    let consumeJumpPressed = false;

    this.prevPosition.copy(this.currPosition);

    if (this.grabCarry.isGrabbing && (input.jumpPressed || input.interactPressed)) {
      consumeInteractPressed = input.interactPressed;
      consumeJumpPressed = input.jumpPressed;
      this.fsm.requestState(STATE.idle);
    }

    if (this.grabCarry.isCarrying) {
      if (input.primaryPressed || input.interactPressed) {
        // Defer throw physics to animation release marker (OverhandThrow.release).
        // Direction is recomputed at release time so the throw follows current aim.
        if (this.animator) {
          this.pendingThrow = true;
          this.animator.playOneShot(PLAYER_PROFILE.throwClip ?? "OverhandThrow", 0.1);
        } else {
          this.throwCarriedObject();
        }
        this.eventBus.emit("camera:resetConfig", undefined);
        this.fsm.requestState(this.hasMovementInput(input) ? STATE.move : STATE.idle);
      } else if (input.crouchPressed) {
        this.grabCarry.dropCarried(
          this.currPosition,
          this.currentCapsuleHalfHeight,
          this.getCameraForward(),
          this.eventBus,
        );
        this.eventBus.emit("camera:resetConfig", undefined);
        this.fsm.requestState(this.hasMovementInput(input) ? STATE.move : STATE.idle);
      }
    }

    // A rope launch spends the jump press; do not let it also fire an air jump.
    if (this.ropeReleasedThisStep && input.jumpPressed) consumeJumpPressed = true;
    this.ropeReleasedThisStep = false;

    const inputForFsm: InputState =
      consumeInteractPressed || consumeJumpPressed
        ? {
            ...input,
            interactPressed: consumeInteractPressed ? false : input.interactPressed,
            jumpPressed: consumeJumpPressed ? false : input.jumpPressed,
          }
        : input;

    // -- Jump buffer --
    if (inputForFsm.jumpPressed) {
      this.jumpBufferRemaining = this.config.jumpBufferTime;
    } else {
      this.jumpBufferRemaining = Math.max(0, this.jumpBufferRemaining - dt);
    }

    // -- Sync physics state --
    const pos = this.body.translation();
    const vel = this.body.linvel();
    _currentPos.set(pos.x, pos.y, pos.z);
    _currentVel.set(vel.x, vel.y, vel.z);
    this.prevVerticalVelocity = this.verticalVelocity;
    this.verticalVelocity = _currentVel.y;
    this.cachedHorizontalSpeed = Math.hypot(_currentVel.x, _currentVel.z);
    this.justGrounded = false;

    if (this.currentMode.id !== "rope" && this.currentMode.id !== "ladder") {
      const preGroundCtx = this.buildContext();
      if (this.currentMode.id === "grounded") {
        (this.currentMode as GroundedMode).prepareForGroundRefresh(preGroundCtx, inputForFsm.crouch, dt);
      }
      refreshPlayerGroundState(preGroundCtx, dt);
      const stableGround = resolveStableGroundedState(
        preGroundCtx.groundInfo,
        this.verticalVelocity,
        this.stableGroundGraceRemaining,
        dt,
      );
      preGroundCtx.stableGrounded = stableGround.stableGrounded;
      this.stableGroundGraceRemaining = stableGround.graceRemaining;
      this.syncFromContext(preGroundCtx);
    }

    // -- Determine target mode --
    const targetModeId = this.determineTargetMode(inputForFsm, this.stableGrounded);

    // -- Switch mode if needed --
    if (targetModeId !== this.currentMode.id) {
      this.switchMode(targetModeId);
    }

    // -- FSM update (skip for ladder — LadderMode handles its own FSM) --
    if (this.currentMode.id !== "ladder") {
      const groundedForFsm = this.currentMode.id === "rope" ? false : this.stableGrounded;
      this.fsm.handleInput(inputForFsm, groundedForFsm);
      this.fsm.update(dt);
    }

    // -- Rotation (skip for ladder; on a rope the hero turns toward the push) --
    if (this.currentMode.id !== "ladder") {
      const grabAxis = this.grabCarry.grabAxis;
      if (this.fsm.current === STATE.grab && grabAxis) {
        // Face the box: rotate toward -grabAxis (face normal points away from player)
        _desiredMove.set(-grabAxis.x, 0, -grabAxis.z);
        this.rotateToward(_desiredMove, dt);
      } else {
        const desiredInputDir = this.computeMovementDirection(inputForFsm);
        if (desiredInputDir.lengthSq() > 0.0001) {
          this.rotateToward(desiredInputDir, dt);
        }
      }
    }

    // The facing only turns in fixed steps, so measure its rate here for the run lean.
    const facing = this.mesh.rotation.y;
    const turned = ((facing - this.turnRateBaseYaw + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
    this.turnRate = turned / dt;
    this.turnRateBaseYaw = facing;

    // -- Delegate to current mode --
    const ctx = this.buildContext();
    const nextModeId = this.currentMode.fixedUpdate(ctx, inputForFsm, dt);
    this.syncFromContext(ctx);

    if (nextModeId !== null && nextModeId !== this.currentMode.id) {
      this.switchMode(nextModeId);
    }

    // -- Grab/carry updates (mode-independent) --
    if (this.grabCarry.isGrabbing) {
      const v = this.body.linvel();
      const step = this.grabCarry.updateGrab(_currentPos, _grabPlayerVel.set(v.x, v.y, v.z), dt);
      // The box dropped off a ledge or got left behind: let go (GrabState.exit ends the grab).
      if (step.release) this.fsm.requestState(STATE.idle);
      this.emitGrabScrape(dt);
    }
    if (this.grabCarry.isCarrying) {
      if (this.hasCarrySocket) {
        _carryTargetPos.copy(this.cachedCarrySocketPos);
        _carryTargetRot.copy(this.cachedCarrySocketRot);
      } else {
        this.computeCarryAnchor(_carryTargetPos, _carryTargetRot);
      }
      this.grabCarry.updateCarryTarget(_carryTargetPos, _carryTargetRot);
    }
  }

  /**
   * Determine which mode should be active based on current state.
   * Priority: rope > ladder > grounded > air.
   */
  private determineTargetMode(input: InputState, groundedForTransitions: boolean): string {
    if (this.ropeAttached) return "rope";

    const movementLocked = this.fsm.current === STATE.interact;
    const inLadderZone = this.isInsideLadder(_currentPos);
    // Only allow jump to trigger ladder grab while airborne — grounded jumps
    // should fire normally even inside a ladder zone.
    const wantsLadder =
      !movementLocked &&
      (input.forward || input.backward || (input.jumpPressed && !groundedForTransitions) || this.onLadder);
    if (inLadderZone && wantsLadder) return "ladder";

    // When leaving ladder zone, restore gravity
    if (this.currentMode.id === "ladder" && !inLadderZone) {
      return groundedForTransitions ? "grounded" : "air";
    }

    // If currently in grounded or air mode, let the mode itself decide transitions
    // via its fixedUpdate return value.
    // When leaving ladder (e.g. jump dismount), route to air if not grounded.
    if (this.currentMode.id === "ladder") {
      return groundedForTransitions ? "grounded" : "air";
    }
    if (this.currentMode.id === "grounded" && !groundedForTransitions) {
      return "air";
    }
    if (this.currentMode.id === "air" && groundedForTransitions) {
      return "grounded";
    }
    return this.currentMode.id;
  }

  private switchMode(modeId: string): void {
    const mode = this.modes.get(modeId);
    if (!mode) return;
    const ctx = this.buildContext();
    this.currentMode.exit?.(ctx);
    this.syncFromContext(ctx);
    this.currentMode = mode;
    const enterCtx = this.buildContext();
    this.currentMode.enter?.(enterCtx);
    this.syncFromContext(enterCtx);
  }

  private isInsideLadder(position: THREE.Vector3): boolean {
    return findLadder(this.ladderZones, position, this.currentCapsuleHalfHeight) !== null;
  }

  postPhysicsUpdate(_dt: number): void {
    if (!this.active) return;
    const pos = this.body.translation();
    this.currPosition.set(pos.x, pos.y, pos.z);
  }

  update(_dt: number, alpha: number): void {
    if (!this.active) {
      this.dropShadow.update(null, null, 0);
      return;
    }
    this.mesh.position.lerpVectors(this.prevPosition, this.currPosition, alpha);
    this.updateDropShadow();
    const target = this.isCrouched ? 1 : 0;
    this.crouchVisual += (target - this.crouchVisual) * (1 - Math.exp(-12 * _dt));
    // Animated characters already have real crouch clips and collider-height
    // changes. Scaling the whole visual root here causes obvious deformation,
    // so keep the hero mesh at unit scale and reserve crouchVisual for camera
    // offset smoothing (and any future fallback-only visuals).
    this.mesh.scale.set(1, 1, 1);
    this.characterModel?.setVisualLift(this.updateGroundContactLift(_dt));
    // Squash & stretch: impulses come from jump/land events; a fast fall also stretches a little.
    const fallSpeed = this.isGrounded ? 0 : -this.verticalVelocity;
    this.squashStretch.setTarget(Math.min(0.07, Math.max(0, (fallSpeed - 3) * 0.012)));
    this.characterModel?.setSquashStretch(this.squashStretch.update(_dt));
    // Bank into turns while running on the ground (carrying included); ease back upright otherwise.
    const running = this.isGrounded && (this.fsm.current === STATE.move || this.fsm.current === STATE.carry);
    const leanTarget = running ? computeRunLean(this.cachedHorizontalSpeed, this.turnRate) : 0;
    this.runLean += (leanTarget - this.runLean) * (1 - Math.exp(-10 * _dt));
    this.characterModel?.setLean(this.runLean);
    // On a rope the model hangs behind its grip; on a ladder it hugs the rungs.
    const climbing = this.currentMode.id === "ladder";
    const hangTarget = this.ropeAttached ? ROPE_HANG_BACK : climbing ? -LADDER_HUG : 0;
    this.ropeHangBack += (hangTarget - this.ropeHangBack) * (1 - Math.exp(-12 * _dt));
    this.characterModel?.setHangBack(this.ropeHangBack);
    const stillStanding = this.fsm.current === STATE.idle || this.fsm.current === STATE.interact;
    if (this.celebrateRemaining > 0) {
      // A dance or fidget holds while the hero stands still; any move or jump ends it early.
      this.celebrateRemaining -= _dt;
      this.idleSeconds = 0;
      if (this.celebrateRemaining <= 0 || !stillStanding) {
        this.celebrateRemaining = 0;
        this.animator?.stopLoopOverride();
      }
    } else if (this.fsm.current === STATE.idle && this.isGrounded) {
      this.idleSeconds += _dt;
      const fidgets = PLAYER_PROFILE.idleFidgetClips;
      if (this.idleSeconds > IDLE_FIDGET_AFTER && fidgets?.length) {
        this.celebrateRemaining = IDLE_FIDGET_SECONDS;
        this.animator?.playLoopOverride(fidgets[this.idleFidgetIndex++ % fidgets.length], 0.4);
      }
    } else {
      this.idleSeconds = 0;
    }
    const sprinting = this.cachedHorizontalSpeed > this.config.moveSpeed * 1.12;
    this.characterModel?.face?.mood.setBase(baseMoodFor(this.fsm.current, fallSpeed, sprinting));
    this.characterModel?.update(_dt, this.cachedHorizontalSpeed);
    this.damagePulse += (0 - this.damagePulse) * (1 - Math.exp(-18 * _dt));
    if (this.damageBlinkActive) {
      this.damageBlinkTime += _dt;
    }
    const blinkPulse = this.damageBlinkActive && Math.floor(this.damageBlinkTime / 0.12) % 2 === 0 ? 0.95 : 0;
    this.applyDamageVisual(Math.max(this.damagePulse, blinkPulse));
    const animSpeed = this.currentMode.id === "ladder" ? Math.abs(this.body.linvel().y) : this.cachedHorizontalSpeed;
    this.animator?.setSpeed(animSpeed);
    this.animator?.setForwardAlignment(this.computeForwardAlignment());
    this.animator?.setState(this.fsm.current);
    // Drive grab animation speed by box displacement (not player velocity)
    if (this.fsm.current === STATE.grab && this.grabCarry.grabAxis) {
      const boxBody = this.grabCarry.grabbedRigidBody;
      if (boxBody) {
        const bv = boxBody.linvel();
        const axis = this.grabCarry.grabAxis;
        const signedSpeed = bv.x * axis.x + bv.z * axis.z;
        this.animator?.setGrabSpeed(signedSpeed);
      }
    }
    this.animator?.setArmReach(
      this.ropeAttached
        ? _armReachTarget.copy(this.mesh.position).setY(this.mesh.position.y + ROPE_GRIP_ABOVE_CENTER)
        : null,
    );
    this.animator?.setLadder(
      climbing ? findLadder(this.ladderZones, this.mesh.position, this.currentCapsuleHalfHeight) : null,
    );
    this.animator?.update(_dt);

    this.refreshCarrySocketCache();

    // Carried object positioning is now handled in fixedUpdate for proper
    // kinematic velocity computation via setNextKinematicTranslation.
  }

  setInput(input: InputState): void {
    this.lastInput = input;
  }

  setActive(active: boolean): void {
    this.active = active;
  }

  /**
   * Launch the hero straight up (enemy stomps, bounce pads): keeps horizontal momentum,
   * refills air jumps and leaves the ground cleanly.
   */
  launch(upSpeed: number): void {
    const v = this.body.linvel();
    this.body.setLinvel({ x: v.x, y: upSpeed, z: v.z }, true);
    this.motor.onJumpFired();
    this.jumpActive = false;
    this.remainingAirJumps = this.config.maxAirJumps;
    this.verticalVelocity = upSpeed;
    this.squashStretch.impulse(3);
  }

  /**
   * Move the hero through a portal: new capsule centre and velocity, and turn the facing by
   * `yawDelta`. Interpolation history is reset so the render does not smear across the jump.
   */
  portalWarp(center: THREE.Vector3, velocity: THREE.Vector3, yawDelta: number): void {
    this.body.setTranslation({ x: center.x, y: center.y, z: center.z }, true);
    this.body.setLinvel({ x: velocity.x, y: velocity.y, z: velocity.z }, true);
    this.currPosition.copy(center);
    this.prevPosition.copy(center);
    this.mesh.position.copy(center);
    this.mesh.rotation.y += yawDelta;
    // A portal turn is a teleport, not a turn: keep it out of the run lean.
    this.turnRateBaseYaw += yawDelta;
    this.verticalVelocity = velocity.y;
  }

  /** Shove the hero away along (dirX, dirZ) with a small hop, e.g. when hit by an enemy. */
  knockback(dirX: number, dirZ: number, horizontalSpeed: number, upSpeed: number): void {
    const len = Math.hypot(dirX, dirZ) || 1;
    this.body.setLinvel({ x: (dirX / len) * horizontalSpeed, y: upSpeed, z: (dirZ / len) * horizontalSpeed }, true);
    this.motor.onJumpFired();
    this.jumpActive = false;
    this.verticalVelocity = upSpeed;
    this.launchCarryRemaining = KNOCKBACK_CARRY_TIME;
  }

  suppressInteract(frames = 2): void {
    this.interactSuppressFrames = frames;
  }

  setEnabled(enabled: boolean): void {
    this.body.setEnabled(enabled);
    this.mesh.visible = enabled;
  }

  startGrab(body: RAPIER.RigidBody, offset?: THREE.Vector3, grabWeight?: number): void {
    this.grabCarry.startGrab(body, this.currPosition, this.config.capsuleRadius, offset, grabWeight);
    if (this.grabCarry.isGrabbing) {
      this.fsm.requestState(STATE.grab);
      this.eventBus.emit("camera:applyConfig", GRAB_CAMERA_CONFIG);
    }
  }

  endGrab(): void {
    this.grabCarry.endGrab(this.eventBus);
    this.eventBus.emit("camera:resetConfig", undefined);
  }

  startCarry(object: CarryableObject): void {
    this.grabCarry.startCarry(object);
    if (this.grabCarry.isCarrying) {
      this.refreshCarrySocketCache();
      this.fsm.requestState(STATE.carry);
    }
  }

  private hasMovementInput(input: InputState): boolean {
    return input.moveX !== 0 || input.moveY !== 0;
  }

  setLadderZones(zones: readonly LadderZone[]): void {
    this.ladderZones = zones;
  }

  getRespawnPoint(): SpawnPointData | null {
    return this.respawnPoint;
  }

  setRespawnPoint(spawn: SpawnPointData): void {
    this.respawnPoint = {
      position: spawn.position.clone(),
      rotation: spawn.rotation?.clone(),
    };
  }

  respawn(): void {
    if (!this.respawnPoint) return;
    this.spawn(this.respawnPoint);
  }

  attachToRope(): void {
    this.ropeAttached = true;
    this.switchMode("rope");
  }

  /** Puff dust along a sliding box's base a few times a second so pushing reads as weight. */
  private emitGrabScrape(dt: number): void {
    this.grabScrapeTimer -= dt;
    if (this.grabScrapeTimer > 0) return;
    const scrape = this.grabCarry.getGrabScrape(_grabScrapePos);
    if (!scrape || scrape.speed < 0.4) return;
    this.grabScrapeTimer = 0.09;
    this.eventBus.emit("interaction:grabScrape", {
      position: _grabScrapePos.clone(),
      speed: scrape.speed,
      halfWidth: scrape.halfWidth,
    });
  }

  /** Leave the rope (RopeMode then hands over to air). A jump-off plays as a jump. */
  detachFromRope(jumped = false): void {
    this.ropeAttached = false;
    this.ropeReleasedThisStep = true;
    this.fsm.requestState(jumped ? STATE.jump : STATE.air);
    // Air control would brake an idle stick to a stop; let the swing carry the hero first.
    this.launchCarryRemaining = ROPE_LAUNCH_CARRY_TIME;
    if (jumped) {
      const position = this.body.translation();
      _ropeJumpPos.set(position.x, position.y, position.z);
      // A launch from a swing is an aerial jump: sparkle burst and the bigger camera kick, no ground puff.
      this.eventBus.emit("player:jumped", {
        airJump: true,
        run: false,
        jumpVel: this.body.linvel().y,
        position: _ropeJumpPos.clone(),
        groundPosition: _ropeJumpPos.clone(),
      });
    }
  }

  getCameraForward(): THREE.Vector3 {
    _forward.set(0, 0, -1).applyAxisAngle(_worldUp, this.cameraYaw);
    return _forward;
  }

  getCameraRight(): THREE.Vector3 {
    _right.set(1, 0, 0).applyAxisAngle(_worldUp, this.cameraYaw);
    return _right;
  }

  computeMovementDirection(input: InputState): THREE.Vector3 {
    const fwd = this.getCameraForward();
    const rgt = this.getCameraRight();
    _desiredMove.set(0, 0, 0);
    _desiredMove.addScaledVector(fwd, input.moveY);
    _desiredMove.addScaledVector(rgt, input.moveX);
    if (_desiredMove.lengthSq() > 1) _desiredMove.normalize();
    return _desiredMove;
  }

  setCameraAim(origin: THREE.Vector3, direction: THREE.Vector3): void {
    this.cameraAimOrigin.copy(origin);
    this.cameraAimDirection.copy(direction).normalize();
  }

  /**
   * Build a stable carry socket in front of the torso.
   * Used as a fallback before the first animated hand socket has been cached.
   */
  private computeCarryAnchor(targetPosition: THREE.Vector3, targetRotation: THREE.Quaternion): void {
    const yaw = this.mesh.rotation.y;
    _carryForward.set(Math.sin(yaw), 0, Math.cos(yaw));
    _carryRight.set(Math.cos(yaw), 0, -Math.sin(yaw));

    targetPosition.copy(this.currPosition).addScaledVector(_carryForward, 0.38).addScaledVector(_carryRight, 0.22);
    targetPosition.y -= 0.02;

    targetRotation.setFromAxisAngle(_worldUp, yaw);
  }

  private refreshCarrySocketCache(): void {
    if (!this.characterModel?.getHandWorldTransform(_carryHandPos, _carryHandRot)) {
      this.hasCarrySocket = false;
      return;
    }

    // Offset from wrist bone into the palm center and slightly forward of the fingers.
    this.cachedCarrySocketPos
      .copy(_carryHandPos)
      .add(new THREE.Vector3(0, 0.075, 0.018).applyQuaternion(_carryHandRot));
    this.cachedCarrySocketRot.copy(_carryHandRot);
    this.hasCarrySocket = true;
  }

  private applyDamageVisual(weight: number): void {
    const clamped = Math.max(0, Math.min(1, weight));
    this.characterModel?.setDamagePulse(clamped);

    const capsuleMaterial = this.capsuleMesh.material;
    if (!(capsuleMaterial instanceof THREE.MeshStandardMaterial)) {
      return;
    }

    _capsuleWorkColor.copy(_capsuleBaseColor).lerp(_capsuleDamageColor, clamped * 0.24);
    capsuleMaterial.color.copy(_capsuleWorkColor);
    capsuleMaterial.emissive.copy(_capsuleDamageColor).multiplyScalar(clamped * 0.58);
    capsuleMaterial.emissiveIntensity = clamped * 0.95;
  }

  private getThrowAimDirection(releaseOrigin: THREE.Vector3): THREE.Vector3 {
    _cameraAimOrigin.copy(this.cameraAimOrigin);
    _cameraAimDirection.copy(this.cameraAimDirection);
    const carriedBody = this.grabCarry.carriedBody;

    const hit = this.physicsWorld.castRay(
      { x: _cameraAimOrigin.x, y: _cameraAimOrigin.y, z: _cameraAimOrigin.z } as RAPIER.Vector3,
      { x: _cameraAimDirection.x, y: _cameraAimDirection.y, z: _cameraAimDirection.z } as RAPIER.Vector3,
      64,
      undefined,
      this.body,
      (collider) => {
        if (collider.isSensor()) return false;
        if (carriedBody && collider.parent() === carriedBody) return false;
        return true;
      },
    );

    if (hit) {
      _throwAimPoint.copy(_cameraAimDirection).multiplyScalar(hit.timeOfImpact).add(_cameraAimOrigin);
      _throwDirection.copy(_throwAimPoint).sub(releaseOrigin);
    } else {
      _throwDirection.copy(_cameraAimDirection);
    }

    if (_throwDirection.lengthSq() < 0.0001) {
      _throwDirection.copy(_cameraAimDirection);
    }

    return _throwDirection.normalize();
  }

  private throwCarriedObject(): void {
    if (!this.grabCarry.isCarrying) return;
    if (!this.hasCarrySocket) {
      this.computeCarryAnchor(_carryTargetPos, _carryTargetRot);
    }
    const releasePos = this.hasCarrySocket ? this.cachedCarrySocketPos : _carryTargetPos;
    const releaseRot = this.hasCarrySocket ? this.cachedCarrySocketRot : _carryTargetRot;
    const throwDirection = this.getThrowAimDirection(releasePos);
    this.grabCarry.throwCarried(throwDirection, this.eventBus, releasePos, releaseRot);
  }

  /** Dot product of facing direction and velocity direction [0..1]. */
  /** Execute the deferred throw when the animation release marker fires. */
  private executePendingThrow(): void {
    if (!this.pendingThrow || !this.grabCarry.isCarrying) {
      this.pendingThrow = false;
      return;
    }
    this.pendingThrow = false;
    this.refreshCarrySocketCache();
    this.throwCarriedObject();
  }

  private computeForwardAlignment(): number {
    const lv = this.body.linvel();
    const hSpeedSq = lv.x * lv.x + lv.z * lv.z;
    if (hSpeedSq < 0.01) return 1;
    const yaw = this.mesh.rotation.y;
    const facingX = Math.sin(yaw);
    const facingZ = Math.cos(yaw);
    const hSpeed = Math.sqrt(hSpeedSq);
    const dot = (facingX * lv.x + facingZ * lv.z) / hSpeed;
    return Math.max(0, dot); // clamp negative (moving backward) to 0
  }

  rotateToward(direction: THREE.Vector3, dt: number): void {
    if (direction.lengthSq() < 0.001) return;
    const targetAngle = Math.atan2(direction.x, direction.z);
    const currentAngle = this.mesh.rotation.y;
    const diff = ((targetAngle - currentAngle + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
    this.mesh.rotation.y += diff * (1 - Math.exp(-this.config.turnSpeed * dt));
  }

  get position(): THREE.Vector3 {
    return this.currPosition;
  }

  /** Heading of the hero's visual (radians about +Y; 0 faces +Z). */
  get facingYaw(): number {
    return this.mesh.rotation.y;
  }

  /** Distance from the capsule centre down to the feet (including the float gap). */
  get feetOffset(): number {
    return this.currentCapsuleHalfHeight + this.config.capsuleRadius + this.config.floatHeight;
  }

  /** Interpolated mesh position for render-frame consumers (camera, lighting). */
  get renderPosition(): THREE.Vector3 {
    return this.mesh.position;
  }

  /** Reset camera to default config (called by states on exit). */
  resetCameraConfig(): void {
    this.eventBus.emit("camera:resetConfig", undefined);
  }

  /** The rigidbody of the currently carried throwable, if any. */
  get carriedBody(): RAPIER.RigidBody | null {
    return this.grabCarry.carriedBody;
  }

  /** Project the drop shadow straight down from the interpolated hero position. */
  private updateDropShadow(): void {
    if (!this.mesh.visible) {
      this.dropShadow.update(null, null, 0);
      return;
    }
    const maxDistance = 30;
    const origin = this.shadowRayOrigin.copy(this.mesh.position);
    const hit = this.physicsWorld.castRayAndGetNormal(
      origin,
      { x: 0, y: -1, z: 0 },
      maxDistance,
      this.collider,
      this.body,
      this.shadowRayFilter,
    );
    if (!hit) {
      this.dropShadow.update(null, null, 0);
      return;
    }
    const feetOffset = this.currentCapsuleHalfHeight + this.config.capsuleRadius + this.config.floatHeight;
    this.shadowHitPoint.set(origin.x, origin.y - hit.timeOfImpact, origin.z);
    this.shadowHitNormal.set(hit.normal.x, hit.normal.y, hit.normal.z);
    this.dropShadow.update(this.shadowHitPoint, this.shadowHitNormal, hit.timeOfImpact - feetOffset);
  }

  /**
   * Where the hero touches the ground: the bottom of the capsule. The capsule rests on the
   * floor (the float spring is far weaker than the hero's weight), so there is no gap to add.
   */
  private readonly _groundPos = new THREE.Vector3();
  get groundPosition(): THREE.Vector3 {
    const capsuleBottom = this.currentCapsuleHalfHeight + this.config.capsuleRadius;
    return this._groundPos.set(this.currPosition.x, this.currPosition.y - capsuleBottom, this.currPosition.z);
  }

  dispose(): void {
    this.scene.remove(this.mesh);
    this.dropShadow.dispose();
    this.capsuleMesh.geometry.dispose();
    (this.capsuleMesh.material as THREE.Material).dispose();
    this.animator?.dispose();
    this.characterModel?.dispose();
    this.physicsWorld.removeBody(this.body);
  }
}
