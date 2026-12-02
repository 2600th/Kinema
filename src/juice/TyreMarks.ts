import * as THREE from "three";
import { attribute, color, smoothstep, uniform } from "three/tsl";
import { MeshBasicNodeMaterial } from "three/webgpu";
import { TyreMarkRibbon, type TyreMarkSample } from "./TyreMarkRibbon";

/** Rubber on a toy floor: the dark ink of the palette rather than black. */
const RUBBER = 0x1c2038;
const MAX_OPACITY = 0.62;
/** Seconds a mark lasts; it fades over the last part of that. */
const LIFETIME = 16;
const FADE_FROM = 0.6;

/**
 * Tyre marks on the ground: a single mesh of ribbons (see TyreMarkRibbon) that fade with age.
 * One draw call however much rubber is down.
 */
export class TyreMarks {
  private readonly ribbon = new TyreMarkRibbon();
  private readonly mesh: THREE.Mesh;
  private readonly clock = uniform(0);

  constructor(private readonly scene: THREE.Scene) {
    const material = new MeshBasicNodeMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    const mark = attribute("mark", "vec3");
    const age = this.clock.sub(mark.y);
    const fresh = smoothstep(LIFETIME * FADE_FROM, LIFETIME, age).oneMinus();
    // Soft shoulders, so a mark reads as rubbed on rather than as a sticker.
    const tread = smoothstep(0.55, 1, mark.z.abs()).oneMinus();
    material.colorNode = color(RUBBER);
    material.opacityNode = mark.x.mul(fresh).mul(tread).mul(MAX_OPACITY);
    this.mesh = new THREE.Mesh(this.ribbon.geometry, material);
    this.mesh.name = "TyreMarks";
    // The ribbons wander all over the level and their bounds change every tick.
    this.mesh.frustumCulled = false;
    this.scene.add(this.mesh);
  }

  lay(samples: readonly TyreMarkSample[], count: number): void {
    this.ribbon.lay(samples, count, this.clock.value);
  }

  update(dt: number): void {
    this.clock.value += dt;
  }

  clear(): void {
    this.ribbon.clear();
  }

  dispose(): void {
    this.scene.remove(this.mesh);
    this.ribbon.dispose();
    (this.mesh.material as THREE.Material).dispose();
  }
}
