import * as THREE from "three";

/** Minimum dimension for any brush axis to prevent degenerate geometry */
export const MIN_BRUSH_DIMENSION = 0.1;

export interface BrushParams {
  anchor: THREE.Vector3;
  current: THREE.Vector3;
  /** Surface normal at placement point — used by wall-aligned brushes (DoorFrame, etc.) */
  normal: THREE.Vector3;
  height: number;
}

export interface BrushDefinition {
  id: string;
  label: string;
  icon: string; // SVG path data (d attribute value)

  /**
   * Player-appropriate default placement params.
   * Merged with generic defaults in BrushPlacementTool.
   * Player capsule: 1.4m tall, 0.6m wide — brushes should be scaled relative to this.
   */
  defaultParams?: Partial<BrushParams>;

  /** Build preview geometry from current placement params */
  buildPreviewGeometry(params: BrushParams): THREE.BufferGeometry;

  /** Compute world transform for preview/final mesh */
  computeTransform(params: BrushParams): {
    position: THREE.Vector3;
    quaternion: THREE.Quaternion;
    scale: THREE.Vector3;
  };

  /** Get default material for this brush */
  getDefaultMaterial(): THREE.MeshStandardMaterial;

  /** Which tab of the piece palette the brush sits in. Defaults to "build". */
  category?: BrushCategory;
  /** One line on what the piece does, shown under the brush bar and in tooltips. */
  hint?: string;
  /**
   * A marker only records a spot: it has no collider and is hidden while playing, when the
   * game puts the real thing (a spinning coin, a checkpoint flag) in its place.
   */
  marker?: boolean;
  /** How far above the surface under the cursor the piece is placed (a coin hovers). */
  placementLift?: number;
  /** Builds the whole object for a piece made of several meshes; replaces geometry + material. */
  createObject?(): THREE.Object3D;
  /**
   * Collider shape: a box around the piece (the default), an upright cylinder, the piece's own
   * triangles ("mesh", for ramps, arches and trees), or "none" for decoration to walk through.
   */
  collider?: "box" | "cylinder" | "mesh" | "none";
  /** Physics type a newly placed piece starts with. Defaults to "static". */
  physics?: "static" | "dynamic" | "kinematic";
  /** Body tuning for a piece placed as dynamic (a crate that can be pushed). */
  body?: { mass?: number; linearDamping?: number; angularDamping?: number };
}

export type BrushCategory = "build" | "play" | "nature" | "props" | "creatures";

/** Brush defaults merged with the generic 1 m footprint. */
export function defaultBrushParams(brush: BrushDefinition): BrushParams {
  const bp = brush.defaultParams;
  return {
    anchor: bp?.anchor?.clone() ?? new THREE.Vector3(0, 0, 0),
    current: bp?.current?.clone() ?? new THREE.Vector3(1, 0, 1),
    normal: bp?.normal?.clone() ?? new THREE.Vector3(0, 1, 0),
    height: bp?.height ?? 1,
  };
}

/** The object a brush places, at the origin with unit scale. */
export function createBrushObject(brush: BrushDefinition): THREE.Object3D {
  const object =
    brush.createObject?.() ??
    new THREE.Mesh(brush.buildPreviewGeometry(defaultBrushParams(brush)), brush.getDefaultMaterial());
  object.traverse((child) => {
    if (child instanceof THREE.Mesh) {
      child.castShadow = true;
      child.receiveShadow = true;
    }
  });
  return object;
}

export function snapValue(value: number, step: number): number {
  const s = Math.max(1e-6, Math.abs(step));
  return Math.round(value / s) * s;
}

export function computeRectFootprint(
  anchor: THREE.Vector3,
  current: THREE.Vector3,
): { width: number; depth: number; center: THREE.Vector3 } {
  const diff = current.clone().sub(anchor);
  const width = Math.max(MIN_BRUSH_DIMENSION, Math.abs(diff.x));
  const depth = Math.max(MIN_BRUSH_DIMENSION, Math.abs(diff.z));
  const center = anchor.clone().add(current).multiplyScalar(0.5);
  center.y = anchor.y;
  return { width, depth, center };
}
