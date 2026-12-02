import * as THREE from "three";

export interface DropShadowLook {
  scale: number;
  opacity: number;
}

/** Shadow size/strength for a given height above the ground (m). Hidden (opacity 0) past `maxHeight`. */
export function dropShadowLook(height: number, maxHeight: number, baseOpacity: number): DropShadowLook {
  const t = Math.min(1, Math.max(0, height / maxHeight));
  if (height > maxHeight) return { scale: 0.5, opacity: 0 };
  // Shrinks and softens as the hero rises, like a contact shadow under a small sun disc, but stays
  // firm through a jump's height: it is how the player judges where they will come down.
  return { scale: 1 - 0.45 * t, opacity: baseOpacity * (1 - 0.5 * t) };
}

let sharedTexture: THREE.CanvasTexture | null = null;

function getShadowTexture(): THREE.CanvasTexture {
  if (sharedTexture) return sharedTexture;
  const size = 64;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    const gradient = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    // A firm core with a short soft edge: a disc, not a smudge.
    gradient.addColorStop(0, "rgba(255,255,255,1)");
    gradient.addColorStop(0.62, "rgba(255,255,255,0.96)");
    gradient.addColorStop(0.86, "rgba(255,255,255,0.4)");
    gradient.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, size, size);
  }
  sharedTexture = new THREE.CanvasTexture(canvas);
  sharedTexture.colorSpace = THREE.SRGBColorSpace;
  return sharedTexture;
}

const UP = new THREE.Vector3(0, 1, 0);

export interface DropShadowOptions {
  /** Shadow radius on the ground when touching it (m). */
  radius: number;
  /** Height above ground where the shadow fades out (m). */
  maxHeight: number;
  /** Opacity when touching the ground. */
  opacity: number;
  color: THREE.ColorRepresentation;
}

// Strong on purpose: the lit floor is brighter than white before tone mapping, so a gentle blend
// all but disappears on pale tiles, and the sun's own shadow (off to one side) reads louder.
const DEFAULT_OPTIONS: DropShadowOptions = { radius: 0.44, maxHeight: 12, opacity: 0.66, color: 0x1c2748 };

/**
 * Platformer drop shadow: a soft disc projected straight down onto whatever is below a
 * character. It shows exactly where a jump will land even when the sun's shadow falls
 * sideways or shadows are disabled, so it is kept on every quality tier.
 */
export class DropShadow {
  readonly mesh: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  private readonly options: DropShadowOptions;

  constructor(options: Partial<DropShadowOptions> = {}) {
    this.options = { ...DEFAULT_OPTIONS, ...options };
    const geometry = new THREE.PlaneGeometry(this.options.radius * 2, this.options.radius * 2).rotateX(-Math.PI / 2);
    const material = new THREE.MeshBasicMaterial({
      map: getShadowTexture(),
      color: this.options.color,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
      toneMapped: false,
    });
    this.mesh = new THREE.Mesh(geometry, material);
    this.mesh.name = "DropShadow";
    this.mesh.renderOrder = 1;
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
  }

  /**
   * Place the shadow at a ground hit. Pass null when nothing is below (or the owner is hidden).
   * `height` is the gap between the character's feet and the hit point.
   */
  update(hitPoint: THREE.Vector3 | null, normal: THREE.Vector3 | null, height: number): void {
    if (!hitPoint) {
      this.mesh.visible = false;
      return;
    }
    const look = dropShadowLook(Math.max(0, height), this.options.maxHeight, this.options.opacity);
    this.mesh.visible = look.opacity > 0.01;
    if (!this.mesh.visible) return;
    this.mesh.position.copy(hitPoint);
    if (normal) {
      this.mesh.quaternion.setFromUnitVectors(UP, normal);
      this.mesh.position.addScaledVector(normal, 0.02);
    }
    this.mesh.scale.setScalar(look.scale);
    this.mesh.material.opacity = look.opacity;
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}
