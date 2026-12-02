import type { EventBus } from "@core/EventBus";
import type { RuntimeSystem } from "@core/RuntimeSystem";
import { SquashStretch, volumePreservingScale } from "@juice/SquashStretch";
import * as THREE from "three";

/**
 * Tag any level object with `userData.bouncePad = { strength, radius? }` to make it springy:
 * landing on its top launches the hero straight up at `strength` m/s and the object squashes
 * like rubber. The pad's top is the object's world bounding-box top; `radius` (default: half
 * the box's smaller horizontal side) is the landing area.
 */
export interface BouncePadData {
  strength: number;
  radius?: number;
}

export interface BouncePlayer {
  readonly isActive: boolean;
  readonly groundPosition: THREE.Vector3;
  readonly verticalVelocity: number;
  launch(upSpeed: number): void;
}

interface Pad {
  object: THREE.Object3D;
  baseScale: THREE.Vector3;
  baseY: number;
  center: THREE.Vector3;
  top: number;
  radius: number;
  strength: number;
  cooldown: number;
  squash: SquashStretch;
}

/** Window above/below the pad top in which a landing counts (covers the hero's float gap). */
const LAND_BELOW = 0.25;
const LAND_ABOVE = 0.55;

export function isLandingOnPad(
  feet: { x: number; y: number; z: number },
  verticalVelocity: number,
  pad: { center: { x: number; z: number }; top: number; radius: number },
): boolean {
  if (verticalVelocity > 0.5) return false;
  const dx = feet.x - pad.center.x;
  const dz = feet.z - pad.center.z;
  if (dx * dx + dz * dz > pad.radius * pad.radius) return false;
  return feet.y >= pad.top - LAND_BELOW && feet.y <= pad.top + LAND_ABOVE;
}

export class BouncePadSystem implements RuntimeSystem {
  readonly id = "bounce-pads";
  private pads: Pad[] = [];
  private readonly box = new THREE.Box3();
  private readonly eventPosition = new THREE.Vector3();

  constructor(
    private readonly scene: THREE.Scene,
    private readonly eventBus: EventBus,
    private readonly player: BouncePlayer,
    private readonly vehicles: { isActive(): boolean },
  ) {}

  setupLevel(): void {
    this.collect();
  }

  setupStation(): void {
    this.collect();
  }

  setupCustomLevel(): void {
    this.collect();
  }

  teardownLevel(): void {
    this.restore();
    this.pads = [];
  }

  dispose(): void {
    this.teardownLevel();
  }

  get count(): number {
    return this.pads.length;
  }

  fixedUpdate(dt: number): void {
    if (this.pads.length === 0 || !this.player.isActive || this.vehicles.isActive()) return;
    const feet = this.player.groundPosition;
    for (const pad of this.pads) {
      pad.cooldown = Math.max(0, pad.cooldown - dt);
      if (pad.cooldown > 0 || !isLandingOnPad(feet, this.player.verticalVelocity, pad)) continue;
      this.player.launch(pad.strength);
      pad.squash.impulse(-6);
      pad.cooldown = 0.25;
      this.eventBus.emit("bounce:launched", {
        position: this.eventPosition.set(pad.center.x, pad.top, pad.center.z),
        strength: pad.strength,
      });
      break;
    }
  }

  update(dt: number): void {
    for (const pad of this.pads) {
      const { xz, y } = volumePreservingScale(pad.squash.update(dt));
      pad.object.scale.set(pad.baseScale.x * xz, pad.baseScale.y * y, pad.baseScale.z * xz);
    }
  }

  private collect(): void {
    this.restore();
    this.pads = [];
    this.scene.updateMatrixWorld();
    this.scene.traverse((object) => {
      const data = object.userData.bouncePad as BouncePadData | undefined;
      if (!data || !(data.strength > 0)) return;
      this.box.setFromObject(object);
      const size = this.box.getSize(new THREE.Vector3());
      const center = this.box.getCenter(new THREE.Vector3());
      this.pads.push({
        object,
        baseScale: object.scale.clone(),
        baseY: object.position.y,
        center,
        top: this.box.max.y,
        radius: data.radius ?? Math.min(size.x, size.z) / 2,
        strength: data.strength,
        cooldown: 0,
        squash: new SquashStretch(),
      });
    });
  }

  private restore(): void {
    for (const pad of this.pads) pad.object.scale.copy(pad.baseScale);
  }
}
