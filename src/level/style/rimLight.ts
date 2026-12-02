import * as THREE from "three";
import {
  dot,
  float,
  materialColor,
  materialEmissive,
  mix,
  normalView,
  positionViewDirection,
  pow,
  saturate,
  uniform,
} from "three/tsl";

export interface RimLightOptions {
  /** Rim tint. */
  color?: THREE.ColorRepresentation;
  /** Peak added brightness at the silhouette. */
  strength?: number;
  /** Falloff exponent: higher keeps the rim to a thinner edge. */
  power?: number;
  /**
   * "glow" adds light at the edge (coloured surfaces); "tint" shifts the surface colour toward
   * the rim colour instead, for near-white surfaces where added light would just clip to white.
   */
  mode?: "glow" | "tint";
}

type RimMaterial = THREE.MeshStandardMaterial & { emissiveNode?: unknown; colorNode?: unknown };

/**
 * Stylised rim light: a view-facing fresnel term on the material's own emissive (or colour),
 * so characters pop off bright sets the way stylised AAA platformers outline their heroes.
 *
 * The WebGPU renderer turns a classic material into a node material at shader build by
 * copying its fields, so the node set here is picked up there while colour and emissive stay
 * live uniforms (damage flashes and tints keep working). Renderers without
 * node materials ignore the field.
 */
export function applyRimLight(material: THREE.MeshStandardMaterial, options: RimLightOptions = {}): void {
  const rimColor = uniform(new THREE.Color(options.color ?? 0xffffff));
  const facing = saturate(dot(normalView, positionViewDirection));
  const rim = pow(float(1).sub(facing), float(options.power ?? 3)).mul(options.strength ?? 0.5);
  if (options.mode === "tint") {
    (material as RimMaterial).colorNode = mix(materialColor, rimColor, saturate(rim));
  } else {
    (material as RimMaterial).emissiveNode = materialEmissive.add(rimColor.mul(rim));
  }
  material.needsUpdate = true;
}
