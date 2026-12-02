import type { OrbitFollowCamera } from "@camera/OrbitFollowCamera";
import type { PlayerController } from "@character/PlayerController";
import type { EventBus } from "@core/EventBus";
import type {
  Disposable,
  FixedUpdatable,
  InputState,
  PostPhysicsUpdatable,
  SpawnPointData,
  Updatable,
} from "@core/types";
import { NULL_INPUT } from "@core/types";
import type { InteractionManager } from "@interaction/InteractionManager";
import * as THREE from "three";
import type { TyreMark } from "./tyreMarks";
import type { VehicleController } from "./VehicleController";
import { detectVehicleImpact, VehicleLandingTracker } from "./vehicleImpact";

/** Seconds between impact events, so one crash's rebounds read as a single hit. */
const IMPACT_COOLDOWN = 0.25;
/** Seconds between skid puffs per wheel. */
const SKID_INTERVAL = 1 / 20;

export class VehicleManager implements FixedUpdatable, PostPhysicsUpdatable, Updatable, Disposable {
  private static readonly VEHICLE_RESET_Y = -8;
  private vehicles = new Map<string, VehicleController>();
  private active: VehicleController | null = null;
  private lastInput: InputState = NULL_INPUT;
  /** Blocks immediate re-entry on the same tick as an exit. */
  private exitCooldown = 0;
  private unsubs: (() => void)[] = [];
  /** Active vehicle's velocity after its own impulses, before the world step. */
  private readonly preStepVelocity = new THREE.Vector3();
  private hasPreStepVelocity = false;
  private impactCooldown = 0;
  private readonly landingTracker = new VehicleLandingTracker();
  private skidTimer = 0;
  private readonly tyreMarks: TyreMark[] = Array.from({ length: 4 }, () => ({
    wheel: 0,
    position: new THREE.Vector3(),
    intensity: 0,
  }));
  private readonly tyreMarkEvent = { marks: this.tyreMarks, count: 0 };
  private layingRubber = false;

  constructor(
    private eventBus: EventBus,
    private player: PlayerController,
    private camera: OrbitFollowCamera,
    private interactionManager: InteractionManager,
  ) {
    this.unsubs.push(
      this.eventBus.on("vehicle:enter", ({ vehicle }) => {
        this.enterVehicle(vehicle);
      }),
    );
  }

  register(vehicle: VehicleController): void {
    this.vehicles.set(vehicle.id, vehicle);
  }

  getVehicle(id: string): VehicleController | null {
    return this.vehicles.get(id) ?? null;
  }

  getVehicleIds(): string[] {
    return [...this.vehicles.keys()];
  }

  isActive(): boolean {
    return this.active !== null;
  }

  getCameraLookMode(): "full" | "yawOnly" {
    return this.active?.cameraLookMode ?? "full";
  }

  setInput(input: InputState): void {
    this.lastInput = input;
    if (this.active) {
      this.active.setInput(input);
    }
  }

  requestExit(): void {
    if (!this.active) return;
    this.exitVehicle(this.active);
  }

  /** Force-exit the active vehicle (e.g. for level teardown). */
  forceExit(): void {
    if (!this.active) return;
    this.exitVehicle(this.active);
  }

  fixedUpdate(dt: number): void {
    if (this.exitCooldown > 0) this.exitCooldown--;
    if (this.active?.setControlYaw) {
      this.active.setControlYaw(this.camera.getYaw());
    }
    if (this.active) {
      this.emitImpact(this.active, dt);
      this.active.fixedUpdate(dt);
      this.resetIfOutOfBounds(this.active);
      const lv = this.active.body.linvel();
      this.preStepVelocity.set(lv.x, lv.y, lv.z);
      this.hasPreStepVelocity = true;
      const sn = Math.min(Math.hypot(lv.x, lv.z) / 18, 1);
      const handlingFeel = this.active.getHandlingFeelState?.() ?? null;
      this.camera.setVehicleSpeedRatio(sn);
      this.camera.setVehicleHandlingFeel(handlingFeel);
      this.eventBus.emit("vehicle:speedUpdate", { speedNorm: sn });
      this.eventBus.emit("vehicle:handlingUpdate", handlingFeel);
      if (handlingFeel) {
        const landingSpeed = this.landingTracker.update(handlingFeel.grounded, lv.y, dt);
        if (landingSpeed !== null) this.emitImpactEvent(this.active, landingSpeed, true);
      }
      this.emitTyreMarks(this.active, dt);
      return;
    }
    // Keep parked vehicles simulating (e.g., drone auto-landing).
    for (const vehicle of this.vehicles.values()) {
      vehicle.fixedUpdate(dt);
      this.resetIfOutOfBounds(vehicle);
    }
  }

  postPhysicsUpdate(dt: number): void {
    if (this.active) {
      this.active.postPhysicsUpdate(dt);
      return;
    }
    // Keep parked vehicle visuals (and seats) in sync.
    for (const vehicle of this.vehicles.values()) {
      vehicle.postPhysicsUpdate(dt);
    }
  }

  update(dt: number, alpha: number): void {
    if (this.active) {
      this.active.update(dt, alpha);
      return;
    }
    // Keep parked vehicle visuals smooth (e.g., drone auto-landing).
    for (const vehicle of this.vehicles.values()) {
      vehicle.update(dt, alpha);
    }
  }

  dispose(): void {
    for (const unsub of this.unsubs) unsub();
    this.unsubs.length = 0;
    this.clear();
  }

  clear(): void {
    // If the player is seated, restore ownership before disposing vehicles.
    if (this.active) {
      this.eventBus.emit("vehicle:engineStop", undefined);
      this.eventBus.emit("vehicle:handlingUpdate", null);
      this.camera.setChaseMode(false);
      this.camera.setVehicleSpeedRatio(0);
      this.camera.setVehicleHandlingFeel(null);
      this.camera.resetTarget();
      this.camera.resetCameraConfig();
      this.player.setEnabled(true);
      this.player.setActive(true);
      this.interactionManager.setEnabled(true);
      this.active = null;
    }
    for (const vehicle of this.vehicles.values()) {
      vehicle.dispose();
    }
    this.vehicles.clear();
  }

  /** The world step just ended: a big velocity change since the last tick is a crash or landing. */
  private emitImpact(vehicle: VehicleController, dt: number): void {
    this.impactCooldown = Math.max(0, this.impactCooldown - dt);
    if (!this.hasPreStepVelocity || this.impactCooldown > 0) return;
    const impact = detectVehicleImpact(this.preStepVelocity, vehicle.body.linvel());
    if (impact) this.emitImpactEvent(vehicle, impact.impactSpeed, impact.landing);
  }

  private emitImpactEvent(vehicle: VehicleController, impactSpeed: number, landing: boolean): void {
    if (this.impactCooldown > 0) return;
    this.impactCooldown = IMPACT_COOLDOWN;
    const p = vehicle.body.translation();
    this.eventBus.emit("vehicle:impact", { position: new THREE.Vector3(p.x, p.y, p.z), impactSpeed, landing });
  }

  /** Scrubbing tyres leave rubber on the ground every tick and a puff of smoke every so often. */
  private emitTyreMarks(vehicle: VehicleController | null, dt: number): void {
    const count = vehicle?.getTyreMarks?.(this.tyreMarks) ?? 0;
    // One empty report after the last mark lets listeners finish their ribbons.
    if (count > 0 || this.layingRubber) {
      this.tyreMarkEvent.count = count;
      this.eventBus.emit("vehicle:tyreMarks", this.tyreMarkEvent);
    }
    this.layingRubber = count > 0;
    if (count === 0) {
      this.skidTimer = 0;
      return;
    }
    this.skidTimer -= dt;
    if (this.skidTimer > 0) return;
    this.skidTimer = SKID_INTERVAL;
    for (let i = 0; i < count; i++) {
      const mark = this.tyreMarks[i];
      this.eventBus.emit("vehicle:skid", { position: mark.position, intensity: Math.min(1, mark.intensity + 0.25) });
    }
  }

  private enterVehicle(vehicle: VehicleController): void {
    if (this.active || this.exitCooldown > 0) return;
    this.releaseHeldInteractionBeforeEntry();
    this.hasPreStepVelocity = false;
    this.landingTracker.reset();
    this.active = vehicle;
    this.player.setActive(false);
    this.player.setEnabled(false);
    this.interactionManager.setEnabled(false);
    vehicle.body.wakeUp();
    vehicle.enter(this.lastInput);
    vehicle.postPhysicsUpdate(0);
    vehicle.update(0, 1);
    this.camera.applyCameraConfig(vehicle.cameraConfig);
    this.camera.setTarget(vehicle.mesh, {
      body: vehicle.body,
      heightOffset: vehicle.cameraConfig.heightOffset,
      inputProvider: () => this.lastInput,
    });
    this.camera.setChaseMode(true);
    this.camera.resetPitch();
    this.camera.snapToTarget();
    this.eventBus.emit("vehicle:engineStart", undefined);
  }

  private exitVehicle(vehicle: VehicleController): void {
    const spawn = vehicle.exit();
    this.active = null;
    this.emitTyreMarks(null, 0);
    // Spawn player BEFORE snapping camera so it targets the exit point,
    // not the pre-spawn (stale) player position.
    this.player.setEnabled(true);
    this.player.setActive(true);
    this.player.suppressInteract(2);
    this.player.spawn(this.ensureSpawnPoint(spawn));
    this.camera.setChaseMode(false);
    this.camera.setVehicleSpeedRatio(0);
    this.camera.setVehicleHandlingFeel(null);
    this.camera.resetTarget();
    this.camera.resetCameraConfig();
    this.camera.snapToTarget();
    this.interactionManager.setEnabled(true);
    // Block re-entry for 2 ticks (this tick + next) to prevent same-frame re-entry
    // from the interactPressed that triggered the exit.
    this.exitCooldown = 2;
    this.eventBus.emit("vehicle:engineStop", undefined);
    this.eventBus.emit("vehicle:handlingUpdate", null);
    this.eventBus.emit("vehicle:exit", { position: spawn.position });
  }

  private releaseHeldInteractionBeforeEntry(): void {
    if (this.player.grabCarry.isGrabbing) {
      this.player.endGrab();
    }
    if (!this.player.grabCarry.isCarrying) return;

    const standingHalfHeight = this.player.config.capsuleHalfHeight;
    const crouchedHalfHeight = Math.max(0.16, standingHalfHeight - this.player.config.crouchHeightOffset);
    const capsuleHalfHeight = this.player.crouching ? crouchedHalfHeight : standingHalfHeight;
    this.player.grabCarry.dropCarried(
      this.player.position,
      capsuleHalfHeight,
      this.player.getCameraForward(),
      this.eventBus,
    );
  }

  private ensureSpawnPoint(spawn: SpawnPointData): SpawnPointData {
    return {
      position: spawn.position.clone(),
      rotation: spawn.rotation?.clone(),
    };
  }

  private resetIfOutOfBounds(vehicle: VehicleController): void {
    if (!vehicle.resetToSpawn) return;
    const p = vehicle.body.translation();
    if (
      !Number.isFinite(p.x) ||
      !Number.isFinite(p.y) ||
      !Number.isFinite(p.z) ||
      p.y < VehicleManager.VEHICLE_RESET_Y
    ) {
      vehicle.resetToSpawn();
      this.camera.setVehicleSpeedRatio(0);
      this.camera.setVehicleHandlingFeel(vehicle.getHandlingFeelState?.() ?? null);
      this.eventBus.emit("vehicle:speedUpdate", { speedNorm: 0 });
      this.eventBus.emit("vehicle:handlingUpdate", vehicle.getHandlingFeelState?.() ?? null);
    }
  }
}
