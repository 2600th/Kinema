import type { PlayerController } from "@character/PlayerController";
import type { EventBus } from "@core/EventBus";
import type { Disposable, FixedUpdatable, SpawnPointData } from "@core/types";
import { easeOutBack, easeOutCubic, pulse, segment } from "@juice/easing";
import * as THREE from "three";
import { createToyMaterial, TOY_PALETTE } from "./style/toyStyle";

const POLE_HEIGHT = 2.5;
const FLAG_LOW = 0.62;
const FLAG_HIGH = POLE_HEIGHT - 0.5;
/** Seconds the raise-the-flag sequence lasts. */
const ACTIVATE_SECONDS = 1.1;
const IDLE_COLOR = 0x7fb2ff;
const ACTIVE_COLOR = TOY_PALETTE.mint;
/** Checkpoint positions are given this far above the floor; the post stands on the floor itself. */
const FLOOR_CLEARANCE = 0.12;
const RING_RADIUS = 2.2 * 0.6;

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

interface SharedParts {
  base: THREE.BufferGeometry;
  pole: THREE.BufferGeometry;
  knob: THREE.BufferGeometry;
  flag: THREE.BufferGeometry;
  star: THREE.BufferGeometry;
  ring: THREE.BufferGeometry;
  white: THREE.MeshStandardMaterial;
  trim: THREE.MeshStandardMaterial;
}

function createStarGeometry(): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  for (let i = 0; i < 10; i++) {
    const radius = i % 2 === 0 ? 0.27 : 0.125;
    const angle = (i / 10) * Math.PI * 2 + Math.PI / 2;
    const x = Math.cos(angle) * radius;
    const y = Math.sin(angle) * radius;
    if (i === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  }
  shape.closePath();
  return new THREE.ExtrudeGeometry(shape, {
    depth: 0.08,
    bevelEnabled: true,
    bevelSize: 0.03,
    bevelThickness: 0.03,
    bevelSegments: 2,
  }).translate(0, 0, -0.04);
}

/** A swallow-tailed pennant hanging off the +X side of the pole, hinged at x = 0. */
function createFlagGeometry(): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(0, 0.24);
  shape.lineTo(0.86, 0.2);
  shape.lineTo(0.66, 0);
  shape.lineTo(0.86, -0.2);
  shape.lineTo(0, -0.24);
  shape.closePath();
  return new THREE.ExtrudeGeometry(shape, { depth: 0.03, bevelEnabled: false, steps: 1 }).translate(0, 0, -0.015);
}

/**
 * Checkpoints: a flag post that waits with its pennant lowered and raises it with a flourish
 * when the hero arrives. Handles activation and emits `checkpoint:activated`.
 */
export class CheckpointManager implements FixedUpdatable, Disposable {
  private checkpoints: CheckpointEntry[] = [];
  private activeCheckpointId: string | null = null;
  private shared: SharedParts | null = null;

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

    const flagMaterial = createToyMaterial(IDLE_COLOR, { roughness: 0.5 });
    flagMaterial.side = THREE.DoubleSide;
    const starMaterial = createToyMaterial(0xcfd8e6, { roughness: 0.3, emissive: 0xffc93c, emissiveIntensity: 0 });
    const ringMaterial = new THREE.MeshStandardMaterial({
      color: IDLE_COLOR,
      emissive: IDLE_COLOR,
      emissiveIntensity: 0.35,
      roughness: 0.5,
      transparent: true,
      opacity: 0.85,
    });

    const base = new THREE.Mesh(shared.base, shared.white);
    const baseTrim = new THREE.Mesh(shared.ring, shared.trim);
    baseTrim.rotation.x = Math.PI / 2;
    baseTrim.scale.setScalar(0.36 / RING_RADIUS);
    baseTrim.position.y = 0.2;
    const pole = new THREE.Mesh(shared.pole, shared.white);
    pole.position.y = POLE_HEIGHT / 2 + 0.1;
    const knob = new THREE.Mesh(shared.knob, shared.trim);
    knob.position.y = POLE_HEIGHT + 0.12;
    const star = new THREE.Mesh(shared.star, starMaterial);
    star.position.y = POLE_HEIGHT + 0.6;
    const flag = new THREE.Group();
    flag.position.set(0.07, FLAG_LOW, 0);
    flag.rotation.z = -1.15;
    flag.add(new THREE.Mesh(shared.flag, flagMaterial));
    const ring = new THREE.Mesh(shared.ring, ringMaterial);
    ring.rotation.x = Math.PI / 2;
    ring.position.y = 0.03;
    ring.scale.setScalar(radius / 2.2);

    for (const mesh of [base, pole, knob, star]) mesh.castShadow = true;
    base.receiveShadow = true;
    const post = new THREE.Group();
    post.position.y = -FLOOR_CLEARANCE;
    post.add(base, baseTrim, pole, knob, star, flag, ring);
    group.add(post);
    this.scene.add(group);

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
    const { base, pole, knob, flag, star, ring, white, trim } = this.shared;
    for (const part of [base, pole, knob, flag, star, ring, white, trim]) part.dispose();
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
    flag.position.y = FLAG_LOW + (FLAG_HIGH - FLAG_LOW) * raise;
    flag.rotation.z = -1.15 * (1 - unfurl) + flutter * 0.5;
    flag.rotation.y = flutter * 1.6;
    flagMaterial.color.setHex(IDLE_COLOR).lerp(_activeColor, easeOutCubic(segment(t, 0.05, 0.3)));

    // Star: pops, spins up fast and coasts down to a lazy turn.
    const pop = active ? pulse(segment(t, 0.2, 0.55), 0.25) : 0;
    const spinBoost = active ? 22 * (1 - easeOutCubic(segment(t, 0.2, ACTIVATE_SECONDS))) : 0;
    star.rotation.y += dt * (active ? 1.8 + spinBoost : 0.7);
    star.scale.setScalar(1 + pop * 0.7);
    star.position.y = POLE_HEIGHT + 0.6 + pop * 0.18 + Math.sin(phase * 2.2) * 0.03;
    const lit = easeOutCubic(segment(t, 0.2, 0.25));
    starMaterial.color.setHex(0xcfd8e6).lerp(_goldColor, lit);
    starMaterial.emissiveIntensity = lit * (0.55 + pop * 1.6);

    // Ground ring: a slow idle breath, one bright ripple on activation.
    const ripple = active ? segment(t, 0.05, 0.6) : 1;
    const base = checkpoint.radius / 2.2;
    ring.rotation.z += dt * 0.9;
    ring.scale.setScalar(
      base * (active && ripple < 1 ? 1 + easeOutCubic(ripple) * 0.75 : 1 + Math.sin(phase * 2) * 0.03),
    );
    ringMaterial.color.copy(flagMaterial.color);
    ringMaterial.emissive.copy(flagMaterial.color);
    ringMaterial.emissiveIntensity = 0.35 + (active && ripple < 1 ? (1 - ripple) * 1.6 : 0);
    ringMaterial.opacity = active && ripple < 1 ? 0.85 * (1 - ripple * 0.6) : active ? 0.5 : 0.85;
  }

  private ensureShared(): SharedParts {
    if (!this.shared) {
      this.shared = {
        base: new THREE.CylinderGeometry(0.34, 0.44, 0.22, 20).translate(0, 0.11, 0),
        pole: new THREE.CylinderGeometry(0.07, 0.085, POLE_HEIGHT, 12),
        knob: new THREE.SphereGeometry(0.1, 12, 10),
        flag: createFlagGeometry().scale(1.4, 1.4, 1.4),
        star: createStarGeometry().scale(1.35, 1.35, 1.35),
        ring: new THREE.TorusGeometry(RING_RADIUS, 0.07, 8, 40),
        white: createToyMaterial(TOY_PALETTE.white, { roughness: 0.35 }),
        trim: createToyMaterial(TOY_PALETTE.coral, { roughness: 0.4 }),
      };
    }
    return this.shared;
  }
}

const _activeColor = new THREE.Color(ACTIVE_COLOR);
const _goldColor = new THREE.Color(TOY_PALETTE.sunny);
