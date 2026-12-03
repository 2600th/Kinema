import type { AudioController } from "@audio/AudioManager";
import type { OrbitFollowCamera } from "@camera/OrbitFollowCamera";
import type { PlayerController } from "@character/PlayerController";
import type { EventBus } from "@core/EventBus";
import type { RuntimeSystem } from "@core/RuntimeSystem";
import {
  type Disposable,
  type FixedUpdatable,
  type InputState,
  type PostPhysicsUpdatable,
  STATE,
  type Updatable,
} from "@core/types";
import type { ShadowQualityTier, UserSettingsStore } from "@core/UserSettings";
import { AmbientLifeSystem } from "@creatures/ambient/AmbientLifeSystem";
import { type CreatureDebugEntry, CreatureSystem } from "@creatures/CreatureSystem";
import type { EditorManager } from "@editor/EditorManager";
import type { InputManager, LookState } from "@input/InputManager";
import type { InteractionManager } from "@interaction/InteractionManager";
import { easeInOutCubic } from "@juice/easing";
import { FeedbackPlayer } from "@juice/FeedbackPlayer";
import { FOVPunch } from "@juice/FOVPunch";
import { Hitstop } from "@juice/Hitstop";
import type { LevelManager } from "@level/LevelManager";
import type { ShowcaseStationKey } from "@level/ShowcaseLayout";
import { setGrassPusher } from "@level/style/grass";
import type { PhysicsWorld } from "@physics/PhysicsWorld";
import { PortalSystem } from "@portals/PortalSystem";
import type { RendererManager } from "@renderer/RendererManager";
import { BouncePadSystem } from "@systems/BouncePadSystem";
import { CheckpointObjectiveSystem } from "@systems/CheckpointObjectiveSystem";
import { CoinCollectibleSystem, type CoinDebugEntry } from "@systems/CoinCollectibleSystem";
import { DebugRuntimeSystem } from "@systems/DebugRuntimeSystem";
import { InteractableSystem } from "@systems/InteractableSystem";
import { LevelClearSystem } from "@systems/LevelClearSystem";
import { ParticleSystem } from "@systems/ParticleSystem";
import { type HealthDebugState, PlayerHealthSystem } from "@systems/PlayerHealthSystem";
import { type HazardDebugEntry, SpikeHazardSystem } from "@systems/SpikeHazardSystem";
import type { UIManager } from "@ui/UIManager";
import type { VehicleManager } from "@vehicle/VehicleManager";
import * as THREE from "three";

type DeviceLossCapableRenderer = {
  onDeviceLost?: (payload: { api: string; message: string; reason: unknown }) => void;
};

// Temp vector for speed calculation
const _prevPos = new THREE.Vector3();
const _currPos = new THREE.Vector3();
const _cameraAimOrigin = new THREE.Vector3();
const _cameraAimDirection = new THREE.Vector3();
const SENSITIVITY_STEP = 0.0002;
const GAMEPAD_DEADZONE_STEP = 0.02;
const GAMEPAD_CURVE_STEP = 0.1;
/** Landing speed (m/s) past which a landing counts as hard: a double jump comes down at about 11. */
const HARD_LANDING_SPEED = 11.5;

/**
 * Top-level orchestrator.
 * Wires all systems together and delegates to the game loop.
 */
export class Game implements FixedUpdatable, PostPhysicsUpdatable, Updatable, Disposable {
  private speed = 0;
  private prevPlayerPos = new THREE.Vector3();
  private hasSpeedSample = false;
  private _onDebugKeyDown = this.handleDebugKeyDown.bind(this);
  private audioManager: AudioController;
  private editorManager: EditorManager | null = null;
  private readonly fallRespawnY = -25;
  private isDying = false;
  private unsubs: (() => void)[] = [];

  // Input polling cache (populated once per frame in beginFrame)
  private frameInput: InputState | null = null;
  private frameLook: LookState | null = null;
  /** When set, beginFrame uses this override for N frames (for testing). */
  testInputOverride: InputState | null = null;
  testInputFrames = 0;

  // Debug stats throttle (4 Hz)
  private debugSampleTimer = 0;
  private cachedDebugStats = { physicsMs: 0, drawCalls: 0, triangles: 0, lines: 0, points: 0 };

  // Juice systems
  readonly feedbackPlayer = new FeedbackPlayer();
  private celebrateOrbitFrom = 0;
  readonly hitstop = new Hitstop();
  readonly fovPunch = new FOVPunch();

  // Runtime subsystems
  private systems: RuntimeSystem[] = [];
  private readonly interactableSystem: InteractableSystem;
  private readonly healthSystem: PlayerHealthSystem;
  private readonly spikeHazardSystem: SpikeHazardSystem;
  private readonly creatureSystem: CreatureSystem;
  private readonly ambientLife: AmbientLifeSystem;
  private readonly portalSystem: PortalSystem;
  private readonly coinSystem: CoinCollectibleSystem;
  private readonly debugSystem: DebugRuntimeSystem;

  constructor(
    private renderer: RendererManager,
    private physicsWorld: PhysicsWorld,
    private eventBus: EventBus,
    private inputManager: InputManager,
    private levelManager: LevelManager,
    private playerController: PlayerController,
    private camera: OrbitFollowCamera,
    private interactionManager: InteractionManager,
    private uiManager: UIManager,
    private settings: UserSettingsStore,
    private vehicleManager: VehicleManager,
    audioManager: AudioController,
  ) {
    this.audioManager = audioManager;

    // Wire juice systems
    this.camera.setFOVPunch(this.fovPunch);

    // Create and register subsystems
    this.interactableSystem = new InteractableSystem(
      renderer,
      physicsWorld,
      eventBus,
      interactionManager,
      playerController,
      vehicleManager,
      levelManager,
    );
    this.registerSystem(this.interactableSystem);

    this.healthSystem = new PlayerHealthSystem(eventBus);
    this.registerSystem(this.healthSystem);

    this.spikeHazardSystem = new SpikeHazardSystem(
      renderer.scene,
      playerController,
      vehicleManager,
      this.healthSystem,
      levelManager,
    );
    this.registerSystem(this.spikeHazardSystem);

    this.creatureSystem = new CreatureSystem(
      renderer.scene,
      eventBus,
      playerController,
      vehicleManager,
      this.healthSystem,
      levelManager,
    );
    this.registerSystem(this.creatureSystem);

    this.ambientLife = new AmbientLifeSystem(renderer.scene, physicsWorld, playerController, renderer.camera);
    this.registerSystem(this.ambientLife);

    this.registerSystem(new BouncePadSystem(renderer.scene, eventBus, playerController, vehicleManager));

    this.portalSystem = new PortalSystem(renderer, physicsWorld, eventBus, playerController, camera, vehicleManager);
    this.registerSystem(this.portalSystem);

    this.coinSystem = new CoinCollectibleSystem(
      renderer.scene,
      eventBus,
      playerController,
      vehicleManager,
      levelManager,
    );
    this.registerSystem(this.coinSystem);

    const particleSystem = new ParticleSystem(renderer, eventBus, playerController, vehicleManager);
    this.registerSystem(particleSystem);

    this.debugSystem = new DebugRuntimeSystem(renderer, physicsWorld, eventBus, levelManager);
    this.debugSystem.setNavTargetProvider(this.creatureSystem);
    this.registerSystem(this.debugSystem);

    const checkpointSystem = new CheckpointObjectiveSystem(
      renderer,
      physicsWorld,
      eventBus,
      playerController,
      levelManager,
    );
    this.registerSystem(checkpointSystem);
    this.registerSystem(new LevelClearSystem(eventBus, () => this.coinSystem.getTotalValue()));

    // Respawn at the midpoint of the iris wipe (screen is black)
    this.unsubs.push(
      this.eventBus.on("player:deathMidpoint", () => {
        const pendingResolution = this.healthSystem.consumePendingDeathResolution();
        if (pendingResolution?.mode === "refill") this.healthSystem.refill();
        this.playerController.respawn();
        this.eventBus.emit("player:respawned", { reason: pendingResolution?.reason ?? "fall" });
        this.isDying = false;
      }),
    );

    // Listen for interact state to trigger interactions
    this.unsubs.push(
      this.eventBus.on("player:stateChanged", ({ previous, current }) => {
        if (current === STATE.interact) {
          this.interactionManager.refreshFocusFromPosition(this.playerController.position);
          this.interactionManager.triggerInteraction();
        }
        // Catching a rope: a small jolt as the hero's weight comes onto it.
        if (current === STATE.rope && previous !== STATE.rope) {
          this.camera.addTrauma(0.06);
          this.fovPunch.punch(-1.2);
        }
      }),
      // Camera/juice event handlers (stay in Game)
      this.eventBus.on("player:jumped", ({ airJump }) => {
        if (airJump) {
          this.camera.addTrauma(0.08);
          this.fovPunch.punch(1.5);
        } else {
          this.fovPunch.punch(0.75);
        }
      }),
      this.eventBus.on("player:landed", ({ impactSpeed }) => {
        // An ordinary jump lands at about 9 m/s: a light shake, no freeze. The shake grows with the
        // fall, and only a drop from well above jump height earns the hitstop and FOV punch.
        this.camera.addTrauma(Math.min(0.5, Math.max(0, impactSpeed - 4) * 0.045));
        if (impactSpeed > HARD_LANDING_SPEED) {
          this.hitstop.trigger(0.05);
          this.fovPunch.punch(3);
        }
      }),
      // Stomps freeze a beat (Mario-style), bounces and warps punch the FOV outward.
      this.eventBus.on("creature:stomped", ({ species }) => {
        const chomper = species === "chomper";
        this.feedbackPlayer.play([
          { duration: 0, onStart: () => this.hitstop.trigger(chomper ? 0.07 : 0.03) },
          { duration: 0, onStart: () => this.camera.addTrauma(chomper ? 0.16 : 0.06) },
          { duration: 0, onStart: () => this.fovPunch.punch(chomper ? 2 : 1.2) },
        ]);
      }),
      // Vehicle crashes and hard landings scale shake and FOV kick with the speed lost; big ones freeze a beat.
      this.eventBus.on("vehicle:impact", ({ impactSpeed, landing }) => {
        const k = Math.min(1, Math.max(0, (impactSpeed - 2.5) / 15));
        this.camera.addTrauma(0.1 + k * 0.35);
        this.fovPunch.punch(landing ? -1 - k * 1.5 : -1.5 - k * 2.5);
        if (k > 0.45) this.hitstop.trigger(0.05);
      }),
      this.eventBus.on("bounce:launched", () => {
        this.feedbackPlayer.play([
          { duration: 0, onStart: () => this.fovPunch.punch(2.4) },
          { duration: 0, onStart: () => this.camera.addTrauma(0.06) },
        ]);
      }),
      // Interaction + lifecycle feedback presets
      this.eventBus.on("interaction:grabStart", () => {
        this.feedbackPlayer.play([
          { duration: 0, onStart: () => this.camera.addTrauma(0.12) },
          { duration: 0, onStart: () => this.fovPunch.punch(-1.5) },
        ]);
      }),
      this.eventBus.on("interaction:throw", () => {
        this.feedbackPlayer.play([
          { duration: 0, onStart: () => this.fovPunch.punch(2.0) },
          { duration: 0, onStart: () => this.camera.addTrauma(0.15) },
          { duration: 0, onStart: () => this.hitstop.trigger(0.03) },
        ]);
      }),
      this.eventBus.on("checkpoint:activated", () => {
        this.feedbackPlayer.play([
          { duration: 0, onStart: () => this.fovPunch.punch(1.5) },
          { duration: 0, onStart: () => this.hitstop.trigger(0.06) },
        ]);
      }),
      this.eventBus.on("level:cleared", () => {
        this.feedbackPlayer.play([
          { duration: 0, onStart: () => this.hitstop.trigger(0.09) },
          { duration: 0, onStart: () => this.fovPunch.punch(3.2) },
          { duration: 0, onStart: () => this.camera.addTrauma(0.2) },
          // Swing the camera round to the hero's side for the victory dance (clear of the beacon ahead).
          {
            duration: 1.5,
            onStart: () => {
              this.celebrateOrbitFrom = this.camera.getYaw();
            },
            onUpdate: (t) => {
              const turn = easeInOutCubic(t) * Math.PI * 0.6;
              this.camera.snapToAngle(this.celebrateOrbitFrom + turn, 0.16);
            },
          },
        ]);
      }),
      this.eventBus.on("player:damaged", ({ reason }) => {
        if (reason === "fall") {
          return;
        }
        this.feedbackPlayer.play([
          { duration: 0, onStart: () => this.camera.addTrauma(0.18) },
          { duration: 0, onStart: () => this.hitstop.trigger(0.045) },
          { duration: 0, onStart: () => this.fovPunch.punch(-1.4) },
        ]);
      }),
      this.eventBus.on("player:dying", () => {
        this.isDying = true;
        this.feedbackPlayer.play([
          { duration: 0, onStart: () => this.camera.addTrauma(0.4) },
          { duration: 0, onStart: () => this.hitstop.trigger(0.12) },
          { duration: 0, onStart: () => this.fovPunch.punch(-3) },
        ]);
      }),
      this.eventBus.on("player:respawned", () => {
        this.isDying = false;
        this.feedbackPlayer.play([
          { duration: 0, onStart: () => this.fovPunch.punch(2.0) },
          { duration: 0, onStart: () => this.camera.addTrauma(0.1) },
        ]);
      }),
      // Debug event handlers that control the renderer (stay in Game)
      this.eventBus.on("debug:showLightHelpers", (enabled) => {
        this.levelManager.setLightDebugEnabled(enabled);
        this.syncDebugPanel();
      }),
      this.eventBus.on("debug:postProcessing", (enabled) => {
        this.renderer.setPostProcessingEnabled(enabled);
      }),
      this.eventBus.on("debug:shadows", (enabled) => {
        this.settings.update({ shadowsEnabled: enabled });
        this.renderer.setShadowsEnabled(enabled);
        this.levelManager.setShadowsEnabled(enabled);
        this.syncDebugPanel();
      }),
      this.eventBus.on("debug:cameraCollision", (enabled) => {
        this.camera.setCollisionEnabled(enabled);
        this.syncDebugPanel();
      }),
      this.eventBus.on("camera:applyConfig", (config) => {
        this.camera.applyCameraConfig(config);
      }),
      this.eventBus.on("camera:resetConfig", () => {
        this.camera.resetCameraConfig();
      }),
      this.eventBus.on("debug:exposure", (value) => {
        this.renderer.setExposure(value);
      }),
      this.eventBus.on("debug:graphicsProfile", ({ profile }) => {
        this.renderer.setGraphicsProfile(profile);
        const flags = this.renderer.getDebugFlags();
        const s = this.settings.update({ graphicsProfile: profile, aaMode: flags.aaMode });
        this.levelManager.setGraphicsProfile(s.graphicsProfile);
        this.syncDebugPanel();
      }),
      this.eventBus.on("debug:aoOnly", (enabled) => {
        this.renderer.setAoOnlyView(enabled);
        this.syncDebugPanel();
      }),
      this.eventBus.on("debug:aaMode", ({ mode }) => {
        this.settings.update({ aaMode: mode });
        this.renderer.setAntiAliasingMode(mode);
        this.syncDebugPanel();
      }),
      this.eventBus.on("debug:ssaoEnabled", (enabled) => {
        this.renderer.setSsaoEnabled(enabled);
      }),
      this.eventBus.on("debug:ssrEnabled", (enabled) => {
        this.renderer.setSsrEnabled(enabled);
      }),
      this.eventBus.on("debug:ssrOpacity", (opacity) => {
        this.renderer.setSsrOpacity(opacity);
      }),
      this.eventBus.on("debug:ssrResolutionScale", (scale) => {
        this.renderer.setSsrResolutionScale(scale);
      }),
      this.eventBus.on("debug:bloomEnabled", (enabled) => {
        this.renderer.setBloomEnabled(enabled);
      }),
      this.eventBus.on("debug:bloomStrength", (strength) => {
        this.renderer.setBloomStrength(strength);
      }),
      this.eventBus.on("debug:vignetteEnabled", (enabled) => {
        this.renderer.setVignetteEnabled(enabled);
      }),
      this.eventBus.on("debug:vignetteDarkness", (darkness) => {
        this.renderer.setVignetteDarkness(darkness);
      }),
      this.eventBus.on("debug:lutEnabled", (enabled) => {
        this.renderer.setLutEnabled(enabled);
      }),
      this.eventBus.on("debug:lutStrength", (strength) => {
        this.renderer.setLutStrength(strength);
      }),
      this.eventBus.on("debug:lutName", (name) => {
        this.renderer.setLutName(name);
      }),
      this.eventBus.on("debug:envBackgroundIntensity", (intensity) => {
        this.renderer.setBackgroundIntensity(intensity);
      }),
      this.eventBus.on("debug:envBackgroundBlurriness", (blurriness) => {
        this.renderer.setBackgroundBlurriness(blurriness);
      }),
      this.eventBus.on("debug:environmentRotation", (rotationDegrees) => {
        this.settings.update({ envRotationDegrees: rotationDegrees });
        this.renderer.setEnvironmentRotationDegrees(rotationDegrees);
        this.syncDebugPanel();
      }),
      this.eventBus.on("debug:environment", (name) => {
        void this.renderer.setEnvironment(name);
      }),
      this.eventBus.on("debug:shadowQuality", ({ tier }) => {
        const shadowQuality = tier as ShadowQualityTier;
        this.settings.update({ shadowQuality });
        this.renderer.setShadowQualityTier(shadowQuality);
        this.levelManager.setShadowQualityTier(shadowQuality);
        this.syncDebugPanel();
      }),
      this.eventBus.on("debug:casEnabled", (enabled) => {
        this.settings.update({ casEnabled: enabled });
        this.renderer.setCasEnabled(enabled);
        this.syncDebugPanel();
      }),
      this.eventBus.on("debug:casStrength", (strength) => {
        this.settings.update({ casStrength: strength });
        this.renderer.setCasStrength(strength);
        this.syncDebugPanel();
      }),
      this.eventBus.on("debug:showShadowFrustums", (enabled) => {
        this.levelManager.setShadowDebugEnabled(enabled);
        this.syncDebugPanel();
      }),
    );
    this.syncDebugPanel();

    // Debug toggle on backtick
    window.addEventListener("keydown", this._onDebugKeyDown);
  }

  registerSystem(system: RuntimeSystem): void {
    this.systems.push(system);
  }

  /** Called once per frame before the fixed-step loop to cache input.
   *  Edge triggers (jumpPressed, etc.) are OR-merged across render frames
   *  so they persist until fixedUpdate consumes them. Without this, high
   *  refresh rates (144Hz+) can drop a jump press that arrives between
   *  physics ticks because a subsequent render-frame poll clears it. */
  beginFrame(dt: number): void {
    if (this.testInputOverride && this.testInputFrames > 0) {
      const fresh = this.testInputOverride;
      if (this.frameInput) {
        this.frameInput = {
          ...fresh,
          jumpPressed: this.frameInput.jumpPressed || fresh.jumpPressed,
          crouchPressed: this.frameInput.crouchPressed || fresh.crouchPressed,
          interactPressed: this.frameInput.interactPressed || fresh.interactPressed,
          primaryPressed: this.frameInput.primaryPressed || fresh.primaryPressed,
        };
      } else {
        this.frameInput = fresh;
      }
      this.testInputFrames--;
      if (this.testInputFrames <= 0) {
        this.testInputOverride = null;
      } else if (fresh.jumpPressed || fresh.crouchPressed || fresh.interactPressed || fresh.primaryPressed) {
        // A press is an edge: it fires once, as a key does, however long the override is held.
        // Left set, it fired again on every later frame and on every extra physics step of a
        // slow one, turning one simulated jump into a ground jump and an air jump.
        this.testInputOverride = {
          ...fresh,
          jumpPressed: false,
          crouchPressed: false,
          interactPressed: false,
          primaryPressed: false,
        };
      }
    } else {
      const fresh = this.inputManager.poll();
      if (this.frameInput) {
        // Merge: keep continuous state from fresh poll, but OR edge triggers
        // so a press that happened in a prior render frame isn't lost.
        this.frameInput = {
          ...fresh,
          jumpPressed: this.frameInput.jumpPressed || fresh.jumpPressed,
          crouchPressed: this.frameInput.crouchPressed || fresh.crouchPressed,
          interactPressed: this.frameInput.interactPressed || fresh.interactPressed,
          primaryPressed: this.frameInput.primaryPressed || fresh.primaryPressed,
        };
      } else {
        this.frameInput = fresh;
      }
    }
    this.frameLook = this.inputManager.pollLook(dt);
  }

  /** Fixed 60Hz tick. */
  fixedUpdate(dt: number): void {
    // Consume cached input from beginFrame. Nulling it ensures edge triggers
    // (jumpPressed etc.) don't re-fire on subsequent substeps in the same frame.
    const input = this.frameInput ?? this.testInputOverride ?? this.inputManager.poll();
    this.frameInput = null;
    this.playerController.setInput(input);
    this.vehicleManager.setInput(input);
    if (this.vehicleManager.isActive() && input.interactPressed) {
      this.vehicleManager.requestExit();
    }

    // Update dynamic level elements (moving platforms, etc.)
    this.levelManager.fixedUpdate(dt);

    // Interaction detection first -- ensures focus is current before player FSM runs
    this.interactionManager.fixedUpdate(dt);

    // Always tick vehicles: active vehicle control OR parked vehicle behaviors (e.g., drone auto-landing).
    this.vehicleManager.fixedUpdate(dt);

    if (!this.vehicleManager.isActive()) {
      // Feed input + camera yaw to player
      this.playerController.cameraYaw = this.camera.getYaw();
      _cameraAimOrigin.copy(this.camera.position);
      this.camera.getForwardDirection(_cameraAimDirection);
      this.playerController.setCameraAim(_cameraAimOrigin, _cameraAimDirection);
      this.playerController.setLadderZones(this.levelManager.getLadderZones());
      this.playerController.fixedUpdate(dt);
      if (this.playerController.position.y < this.fallRespawnY && !this.isDying) {
        this.healthSystem.applyFallDamage(this.playerController.position);
      }
    }
    this.audioManager.fixedUpdate(dt);

    // Tick all registered systems
    for (const system of this.systems) {
      system.fixedUpdate?.(dt);
    }
  }

  /** Runs after each Rapier step so visual sync uses integrated positions. */
  postPhysicsUpdate(dt: number): void {
    if (!this.vehicleManager.isActive()) {
      this.playerController.postPhysicsUpdate(dt);
    }
    this.levelManager.postPhysicsUpdate(dt);
    this.vehicleManager.postPhysicsUpdate(dt);

    // Speed calculation (for debug)
    if (this.vehicleManager.isActive()) {
      this.speed = 0;
      this.hasSpeedSample = false;
    } else {
      _currPos.copy(this.playerController.position);
      if (!this.hasSpeedSample) {
        this.prevPlayerPos.copy(_currPos);
        this.speed = 0;
        this.hasSpeedSample = true;
      } else {
        _prevPos.copy(this.prevPlayerPos);
        const dx = _currPos.x - _prevPos.x;
        const dz = _currPos.z - _prevPos.z;
        this.speed = Math.sqrt(dx * dx + dz * dz) / dt;
        this.prevPlayerPos.copy(_currPos);
      }
    }

    // Tick all registered systems
    for (const system of this.systems) {
      system.postPhysicsUpdate?.(dt);
    }
  }

  /** Render-frame tick. */
  update(dt: number, alpha: number): void {
    if (this.editorManager?.isActive()) {
      this.editorManager.update(dt);
      // Still tick debug system for physics debug view in editor
      this.debugSystem.update?.(dt, alpha);
      this.frameInput = null;
      this.frameLook = null;
      return;
    }
    // Advance feedback effects
    this.feedbackPlayer.update(dt);
    // Update visual interpolation
    if (!this.vehicleManager.isActive()) {
      this.playerController.update(dt, alpha);
    }
    const lightingPos = this.playerController.renderPosition;
    this.levelManager.updateLighting(lightingPos);
    setGrassPusher(lightingPos.x, this.playerController.groundPosition.y, lightingPos.z);
    this.levelManager.update(dt, alpha);
    // Always update vehicles (active + parked) so parked drone/vehicles visually follow physics.
    this.vehicleManager.update(dt, alpha);

    // Tick all registered systems
    for (const system of this.systems) {
      system.update?.(dt, alpha);
    }

    // Use cached look deltas from beginFrame
    const look = this.frameLook ?? this.inputManager.pollLook(dt);
    const lookMode = this.vehicleManager.getCameraLookMode();
    this.camera.handleMouseInput(look.lookDX, lookMode === "yawOnly" ? 0 : look.lookDY);
    this.camera.handleZoomInput(look.wheelDelta);

    // Camera follows player (runs every render frame for smoothness)
    this.camera.update(dt, alpha);
    if (!this.vehicleManager.isActive()) {
      _cameraAimOrigin.copy(this.camera.position);
      this.camera.getForwardDirection(_cameraAimDirection);
      this.playerController.setCameraAim(_cameraAimOrigin, _cameraAimDirection);
    }

    // Debug stats throttled to 4 Hz
    this.debugSampleTimer -= dt;
    if (this.debugSampleTimer <= 0) {
      const renderStats = this.renderer.getRenderStats();
      this.cachedDebugStats.physicsMs = this.physicsWorld.getLastStepMs();
      this.cachedDebugStats.drawCalls = renderStats.drawCalls;
      this.cachedDebugStats.triangles = renderStats.triangles;
      this.cachedDebugStats.lines = renderStats.lines;
      this.cachedDebugStats.points = renderStats.points;
      this.debugSampleTimer = 0.25;
    }

    // Debug panel (frameMs still updates every frame)
    const stateId = this.vehicleManager.isActive() ? "vehicle" : this.playerController.fsm.current;
    const grounded = this.vehicleManager.isActive() ? false : this.playerController.isGrounded;
    this.uiManager.debugPanel.tick(this.speed, stateId, grounded, {
      frameMs: dt * 1000,
      physicsMs: this.cachedDebugStats.physicsMs,
      drawCalls: this.cachedDebugStats.drawCalls,
      triangles: this.cachedDebugStats.triangles,
      lines: this.cachedDebugStats.lines,
      points: this.cachedDebugStats.points,
    });

    // frameInput is consumed by fixedUpdate (set to null there).
    // Do NOT clear it here -- on high-refresh displays, update() runs
    // multiple times between physics ticks, and clearing here would
    // destroy edge triggers before fixedUpdate ever sees them.
    this.frameLook = null;
  }

  /** Push current renderer state to the debug panel. */
  private syncDebugPanel(): void {
    const f = this.renderer.getDebugFlags();
    this.uiManager.debugPanel.syncRenderSettings({
      activeBackend: f.activeBackend,
      showColliders: this.debugSystem.getColliderDebugEnabled(),
      showLightHelpers: this.levelManager.getLightDebugEnabled(),
      cameraCollision: this.camera.getCollisionEnabled(),
      postProcessingEnabled: f.postProcessingEnabled,
      shadowsEnabled: f.shadowsEnabled,
      shadowQuality: f.shadowQuality,
      graphicsProfile: f.graphicsProfile,
      envRotationDegrees: f.envRotationDegrees,
      aaMode: f.aaMode,
      aoOnly: f.aoOnly,
      exposure: f.exposure,
      ssaoEnabled: f.ssaoEnabled,
      ssrEnabled: f.ssrEnabled,
      ssrOpacity: f.ssrOpacity,
      ssrResolutionScale: f.ssrResolutionScale,
      bloomEnabled: f.bloomEnabled,
      bloomStrength: f.bloomStrength,
      casEnabled: f.casEnabled,
      casStrength: f.casStrength,
      vignetteEnabled: f.vignetteEnabled,
      vignetteDarkness: f.vignetteDarkness,
      lutEnabled: f.lutEnabled,
      lutStrength: f.lutStrength,
      lutName: f.lutName,
      envName: f.envName,
      shadowFrustums: this.levelManager.getShadowDebugEnabled(),
    });
  }

  setupLevel(): void {
    for (const system of this.systems) {
      system.setupLevel?.();
    }
    this.audioManager.playMusic(2.0);
  }

  /** Minimal level setup for custom/editor levels -- no procedural showcase content. */
  setupCustomLevel(): void {
    for (const system of this.systems) {
      system.setupCustomLevel?.();
    }
    this.audioManager.playMusic(2.0);
  }

  /** Setup the runtime systems for a single showcase station (`?station=` isolation). */
  setupStation(key: ShowcaseStationKey): void {
    for (const system of this.systems) {
      system.setupStation?.(key);
    }
    this.audioManager.playMusic(2.0);
  }

  teardownLevel(): void {
    this.isDying = false;
    for (const system of this.systems) {
      system.teardownLevel?.();
    }
  }

  setEditorManager(manager: EditorManager): void {
    this.editorManager = manager;
    this.debugSystem.setEditorManager(manager);
  }

  getCollectibleCount(): number {
    return this.coinSystem.getCollectedCount();
  }

  listRemainingCollectibles(): CoinDebugEntry[] {
    return this.coinSystem.listRemainingCoins();
  }

  getHealthState(): HealthDebugState {
    return this.healthSystem.getHealthState();
  }

  getPortalDebugState(): ReturnType<PortalSystem["getDebugState"]> {
    return this.portalSystem.getDebugState();
  }

  listCreatures(): CreatureDebugEntry[] {
    return this.creatureSystem.listCreatures();
  }

  /** How many ambient creatures of each kind are alive. */
  getAmbientCensus(): ReturnType<AmbientLifeSystem["census"]> {
    return this.ambientLife.census();
  }

  listHazards(): HazardDebugEntry[] {
    return this.spikeHazardSystem.listHazards();
  }

  teleportPlayerToCollectible(id?: string): boolean {
    const target = this.coinSystem.getTeleportTarget(id);
    if (!target) {
      return false;
    }

    return this.teleportPlayer(target.clone().add(new THREE.Vector3(0, 0.25, 0)));
  }

  teleportPlayerToHazard(id?: string): boolean {
    const target = this.spikeHazardSystem.getTeleportTarget(id);
    if (!target) {
      return false;
    }

    return this.teleportPlayer(target.clone().add(new THREE.Vector3(0, 0.32, 0)));
  }

  /** Debug teleport: moves the hero without moving where a tumble sends them back to. */
  teleportPlayer(position: THREE.Vector3): boolean {
    const respawnPoint = this.playerController.getRespawnPoint();
    this.playerController.spawn({ position });
    if (respawnPoint) this.playerController.setRespawnPoint(respawnPoint);
    this.camera.snapToTarget();
    return true;
  }

  private handleDebugKeyDown(e: KeyboardEvent): void {
    if (e.code === "Backquote") {
      this.eventBus.emit("debug:toggle", undefined);
      return;
    }
    if (e.code === "F6") {
      e.preventDefault();
      const cycled = this.settings.cycleGraphicsProfile();
      this.renderer.setGraphicsProfile(cycled.graphicsProfile);
      const flags = this.renderer.getDebugFlags();
      const s = this.settings.update({ aaMode: flags.aaMode });
      this.levelManager.setGraphicsProfile(s.graphicsProfile);
      this.syncDebugPanel();
      console.log(`[Settings] graphicsProfile=${s.graphicsProfile}, aaMode=${s.aaMode}`);
      return;
    }
    if (e.code === "F7") {
      e.preventDefault();
      const s = this.settings.update({ invertY: !this.settings.value.invertY });
      this.camera.setInvertY(s.invertY);
      console.log(`[Settings] invertY=${s.invertY}`);
      return;
    }
    if (e.code === "F8") {
      e.preventDefault();
      const s = this.settings.adjustMouseSensitivity(-SENSITIVITY_STEP);
      this.camera.setMouseSensitivity(s.mouseSensitivity);
      console.log(`[Settings] mouseSensitivity=${s.mouseSensitivity.toFixed(4)}`);
      return;
    }
    if (e.code === "F9") {
      e.preventDefault();
      const s = this.settings.adjustMouseSensitivity(SENSITIVITY_STEP);
      this.camera.setMouseSensitivity(s.mouseSensitivity);
      console.log(`[Settings] mouseSensitivity=${s.mouseSensitivity.toFixed(4)}`);
      return;
    }
    if (e.code === "F10") {
      e.preventDefault();
      const s = this.settings.update({ rawMouseInput: !this.settings.value.rawMouseInput });
      this.inputManager.setRawMouseInput(s.rawMouseInput);
      console.log(`[Settings] rawMouseInput=${s.rawMouseInput}`);
      return;
    }
    if (e.code === "F11") {
      e.preventDefault();
      const s = this.settings.update({
        gamepadDeadzone: this.settings.value.gamepadDeadzone - GAMEPAD_DEADZONE_STEP,
      });
      this.inputManager.setGamepadTuning(s.gamepadDeadzone, s.gamepadCurve);
      console.log(`[Settings] gamepadDeadzone=${s.gamepadDeadzone.toFixed(2)}`);
      return;
    }
    if (e.code === "F12") {
      e.preventDefault();
      const s = this.settings.update({
        gamepadDeadzone: this.settings.value.gamepadDeadzone + GAMEPAD_DEADZONE_STEP,
      });
      this.inputManager.setGamepadTuning(s.gamepadDeadzone, s.gamepadCurve);
      console.log(`[Settings] gamepadDeadzone=${s.gamepadDeadzone.toFixed(2)}`);
      return;
    }
    if (e.code === "BracketLeft") {
      e.preventDefault();
      const s = this.settings.update({
        gamepadCurve: this.settings.value.gamepadCurve - GAMEPAD_CURVE_STEP,
      });
      this.inputManager.setGamepadTuning(s.gamepadDeadzone, s.gamepadCurve);
      console.log(`[Settings] gamepadCurve=${s.gamepadCurve.toFixed(2)}`);
      return;
    }
    if (e.code === "BracketRight") {
      e.preventDefault();
      const s = this.settings.update({
        gamepadCurve: this.settings.value.gamepadCurve + GAMEPAD_CURVE_STEP,
      });
      this.inputManager.setGamepadTuning(s.gamepadDeadzone, s.gamepadCurve);
      console.log(`[Settings] gamepadCurve=${s.gamepadCurve.toFixed(2)}`);
    }

    // Simulate GPU device loss (debug only)
    if (e.ctrlKey && e.shiftKey && e.code === "KeyL") {
      e.preventDefault();
      const r = this.renderer.renderer as unknown as DeviceLossCapableRenderer;
      if (typeof r.onDeviceLost === "function") {
        r.onDeviceLost({ api: "WebGPU", message: "Simulated device loss (debug)", reason: null });
        console.warn("[Game] Simulated GPU device loss via Ctrl+Shift+L");
      }
      return;
    }

    // Delegate nav debug keys to DebugRuntimeSystem
    if (this.debugSystem.handleDebugKeyDown(e)) return;
  }

  dispose(): void {
    for (const unsub of this.unsubs) unsub();
    this.unsubs.length = 0;
    window.removeEventListener("keydown", this._onDebugKeyDown);

    // Dispose all registered systems
    for (const system of this.systems) {
      system.dispose();
    }

    this.interactionManager.dispose();
    this.playerController.dispose();
    this.camera.dispose();
    this.audioManager.dispose();
    this.vehicleManager.dispose();
    this.editorManager?.dispose();
    this.uiManager.dispose();
    this.levelManager.dispose();
    this.inputManager.dispose();
    this.physicsWorld.dispose();
    this.renderer.dispose();
    this.eventBus.clear();
  }
}
