import type { PlayerController } from "@character/PlayerController";
import type { EventBus } from "@core/EventBus";
import type { Disposable, FixedUpdatable, SpawnPointData } from "@core/types";
import { easeOutBack, easeOutCubic, pulse, segment } from "@juice/easing";
import * as THREE from "three";
import {
  CHECKPOINT_FLAG_FURLED,
  CHECKPOINT_FLAG_HIGH,
  CHECKPOINT_FLAG_LOW,
  CHECKPOINT_IDLE_COLOR,
  CHECKPOINT_RING_RADIUS,
  CHECKPOINT_STAR_HEIGHT,
  CHECKPOINT_STAR_IDLE_COLOR,
  type CheckpointParts,
  createCheckpointModel,
  createCheckpointParts,
  disposeCheckpointParts,
} from "./style/checkpointModel";
import { TOY_PALETTE } from "./style/toyStyle";

/** Seconds the raise-the-flag sequence lasts. */
const ACTIVATE_SECONDS = 1.1;
const ACTIVE_COLOR = TOY_PALETTE.mint;
/** Checkpoint positions are given this far above the floor; the post stands on the floor itself. */
const FLOOR_CLEARANCE = 0.12;
/** Trigger radius the ground ring is modelled for. */
const RING_TRIGGER_RADIUS = CHECKPOINT_RING_RADIUS / 0.6;

interface CheckpointEntry {
  id: string;
  radius: number;
  position: THREE.Vector3;
  group: THREE.Group;
  flag: THREE.Object3D;
  star: THREE.Mesh;
  ring: THREE.Mesh;
  flagMaterial: THREE.MeshStandardMaterial;
  starMaterial: THREE.MeshStandardMaterial;
  ringMaterial: THREE.MeshStandardMaterial;
  /** Seconds since activation, or -1 while still waiting for the hero. */
  activeFor: number;
  phase: number;
}

/**
 * Checkpoints: a flag post that waits with its pennant lowered and raises it with a flourish
 * when the hero arrives. Handles activation and emits `checkpoint:activated`.
 */
export class CheckpointManager implements FixedUpdatable, Disposable {
  private checkpoints: CheckpointEntry[] = [];
  private activeCheckpointId: string | null = null;
  private shared: CheckpointParts | null = null;

  constructor(
    private scene: THREE.Scene,
    private player: PlayerController,
    private eventBus: EventBus,
  ) {}

  addCheckpoint(id: string, position: THREE.Vector3, radius = 2.2): void {
    const shared = this.ensureShared();
    const group = new THREE.Group();
    group.name = `Checkpoint_${id}`;
    group.position.copy(position);

    const model = createCheckpointModel(shared, radius / RING_TRIGGER_RADIUS);
    model.root.position.y = -FLOOR_CLEARANCE;
    group.add(model.root);
    this.scene.add(group);
    const { flag, star, ring, flagMaterial, starMaterial, ringMaterial } = model;

    this.checkpoints.push({
      id,
      radius,
      position: position.clone(),
      group,
      flag,
      star,
      ring,
      flagMaterial,
      starMaterial,
      ringMaterial,
      activeFor: -1,
      phase: this.checkpoints.length * 1.7,
    });
  }

  fixedUpdate(dt: number): void {
    for (const checkpoint of this.checkpoints) this.animate(checkpoint, dt);

    const playerPos = this.player.position;
    for (const checkpoint of this.checkpoints) {
      if (checkpoint.id === this.activeCheckpointId) continue;
      const distSq = checkpoint.position.distanceToSquared(playerPos);
      if (distSq <= checkpoint.radius * checkpoint.radius) {
        this.activeCheckpointId = checkpoint.id;
        for (const other of this.checkpoints) other.activeFor = other === checkpoint ? 0 : -1;
        this.eventBus.emit("checkpoint:activated", {
          id: checkpoint.id,
          position: {
            x: checkpoint.position.x,
            y: checkpoint.position.y,
            z: checkpoint.position.z,
          },
        });
        return;
      }
    }
  }

  getActiveSpawnPoint(defaultSpawn: SpawnPointData): SpawnPointData {
    const active = this.checkpoints.find((c) => c.id === this.activeCheckpointId);
    if (!active) return defaultSpawn;
    return {
      position: active.position.clone(),
    };
  }

  /** Remove every checkpoint (level teardown). Shared geometry and materials are kept for reuse. */
  clear(): void {
    for (const checkpoint of this.checkpoints) {
      this.scene.remove(checkpoint.group);
      checkpoint.flagMaterial.dispose();
      checkpoint.starMaterial.dispose();
      checkpoint.ringMaterial.dispose();
    }
    this.checkpoints = [];
    this.activeCheckpointId = null;
  }

  dispose(): void {
    this.clear();
    if (!this.shared) return;
    disposeCheckpointParts(this.shared);
    this.shared = null;
  }

  private animate(checkpoint: CheckpointEntry, dt: number): void {
    checkpoint.phase += dt;
    const { flag, star, ring, flagMaterial, starMaterial, ringMaterial, phase } = checkpoint;
    const active = checkpoint.activeFor >= 0;
    if (active) checkpoint.activeFor += dt;
    const t = active ? checkpoint.activeFor : 0;

    // Flag: runs up the pole and snaps out level, then flutters.
    const raise = active ? easeOutBack(segment(t, 0.05, 0.5), 2.2) : 0;
    const unfurl = active ? easeOutBack(segment(t, 0.18, 0.45), 2.6) : 0;
    const flutter = active ? Math.sin(phase * 7) * 0.09 * unfurl : Math.sin(phase * 1.6) * 0.04;
    flag.position.y = CHECKPOINT_FLAG_LOW + (CHECKPOINT_FLAG_HIGH - CHECKPOINT_FLAG_LOW) * raise;
    flag.rotation.z = -1.15 * (1 - unfurl) + flutter * 0.5;
    flag.scale.x = CHECKPOINT_FLAG_FURLED + (1 - CHECKPOINT_FLAG_FURLED) * unfurl;
    flag.rotation.y = flutter * 1.6;
    flagMaterial.color.setHex(CHECKPOINT_IDLE_COLOR).lerp(_activeColor, easeOutCubic(segment(t, 0.05, 0.3)));

    // Star: pops, spins up fast and coasts down to a lazy turn.
    const pop = active ? pulse(segment(t, 0.2, 0.55), 0.25) : 0;
    const spinBoost = active ? 22 * (1 - easeOutCubic(segment(t, 0.2, ACTIVATE_SECONDS))) : 0;
    star.rotation.y += dt * (active ? 1.8 + spinBoost : 0.7);
    star.scale.setScalar(1 + pop * 0.7);
    star.position.y = CHECKPOINT_STAR_HEIGHT + pop * 0.18 + Math.sin(phase * 2.2) * 0.03;
    const lit = easeOutCubic(segment(t, 0.2, 0.25));
    starMaterial.color.setHex(CHECKPOINT_STAR_IDLE_COLOR).lerp(_goldColor, lit);
    starMaterial.emissiveIntensity = lit * (0.55 + pop * 1.6);

    // Ground ring: a slow idle breath, one bright ripple on activation.
    const ripple = active ? segment(t, 0.05, 0.6) : 1;
    const base = checkpoint.radius / RING_TRIGGER_RADIUS;
    ring.rotation.z += dt * 0.9;
    ring.scale.setScalar(
      base * (active && ripple < 1 ? 1 + easeOutCubic(ripple) * 0.75 : 1 + Math.sin(phase * 2) * 0.03),
    );
    ringMaterial.color.copy(flagMaterial.color);
    ringMaterial.emissive.copy(flagMaterial.color);
    ringMaterial.emissiveIntensity = 0.35 + (active && ripple < 1 ? (1 - ripple) * 1.6 : 0);
    ringMaterial.opacity = active && ripple < 1 ? 0.85 * (1 - ripple * 0.6) : active ? 0.5 : 0.85;
  }

  private ensureShared(): CheckpointParts {
    this.shared ??= createCheckpointParts();
    return this.shared;
  }
}

const _activeColor = new THREE.Color(ACTIVE_COLOR);
const _goldColor = new THREE.Color(TOY_PALETTE.sunny);
