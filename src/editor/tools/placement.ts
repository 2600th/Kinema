import * as THREE from "three";
import { isMarkerBrush } from "../brushes/index";
import type { EditorToolContext } from "./EditorTool";

const _plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
const _point = new THREE.Vector3();
const _normal = new THREE.Vector3();
const _from = new THREE.Vector3();
const DOWN = new THREE.Vector3(0, -1, 0);
const _dropRay = new THREE.Raycaster();
/** Steeper than this and a surface is a wall, not somewhere to stand a piece. */
const FLOOR_NORMAL_Y = 0.5;
const MAX_REACH = 500;

/**
 * Where a piece being placed should stand: on the surface under the cursor. On a floor or the
 * top of another piece that is the point hit; against a wall it is the floor beside the wall;
 * over nothing it is the editing grid. Returns false when the cursor points at the sky.
 *
 * The level's meshes are tested rather than its colliders: physics does not step while the
 * editor is open, so its queries do not yet know about pieces placed a moment ago.
 */
export function resolvePlacementPoint(ctx: EditorToolContext, halfFootprint: number, out: THREE.Vector3): boolean {
  ctx.raycaster.setFromCamera(ctx.mouse, ctx.camera);
  const ray = ctx.raycaster.ray;
  const surfaces = ctx.editorObjects
    .filter((obj) => obj.visible !== false && !isMarkerBrush(obj.source.brush))
    .map((obj) => obj.mesh);
  const hit = ctx.raycaster.intersectObjects(surfaces, true).find((entry) => entry.face);

  if (hit?.face) {
    out.copy(hit.point);
    _normal.copy(hit.face.normal).transformDirection(hit.object.matrixWorld);
    if (_normal.y < FLOOR_NORMAL_Y) {
      // A wall: step clear of it, then drop onto whatever is underneath.
      out.x += _normal.x * (halfFootprint + 0.02);
      out.z += _normal.z * (halfFootprint + 0.02);
      _dropRay.set(_from.set(out.x, out.y + 0.05, out.z), DOWN);
      const floor = _dropRay.intersectObjects(surfaces, true)[0];
      out.y = floor ? floor.point.y : ctx.snapGrid.height;
    }
  } else {
    _plane.constant = -ctx.snapGrid.height;
    if (!ray.intersectPlane(_plane, _point) || _point.distanceTo(ray.origin) > MAX_REACH) return false;
    out.copy(_point);
  }

  if (ctx.snapGrid.enabled) {
    const snap = ctx.snapGrid.positionSnap;
    out.x = Math.round(out.x / snap) * snap;
    out.z = Math.round(out.z / snap) * snap;
  }
  return true;
}

/** Clone every material under `object` as a see-through preview material. */
export function makePreview(object: THREE.Object3D): void {
  object.traverse((child) => {
    if (!(child instanceof THREE.Mesh)) return;
    const material = (child.material as THREE.Material).clone();
    material.transparent = true;
    material.opacity = 0.45;
    material.depthWrite = false;
    child.material = material;
    child.castShadow = false;
    child.receiveShadow = false;
  });
}

/** Free a preview's cloned materials, and its geometry unless that is shared with a cached model. */
export function disposePreview(object: THREE.Object3D, disposeGeometry: boolean): void {
  object.traverse((child) => {
    if (!(child instanceof THREE.Mesh)) return;
    (child.material as THREE.Material).dispose();
    if (disposeGeometry) child.geometry.dispose();
  });
}
