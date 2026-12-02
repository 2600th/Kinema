import * as THREE from "three";
import { type PortalFrame, transferPoint } from "./portalMath";

/**
 * Camera for rendering "what you see through a portal". It uses a generalised (off-axis)
 * perspective projection whose image plane is the destination portal's rectangle, so the
 * render maps 1:1 onto the portal surface's regular UVs: no screen-space tricks, which keeps it
 * renderer-agnostic. The near plane sits on the destination portal, clipping anything behind it.
 */
export class PortalCamera extends THREE.PerspectiveCamera {
  constructor() {
    super(60, 1, 0.05, 400);
    this.matrixAutoUpdate = false;
    this.matrixWorldAutoUpdate = false;
  }

  // The projection is set explicitly by setOffAxis; ignore generic updates (e.g. from renderers).
  override updateProjectionMatrix(): void {}
}

const _vr = new THREE.Vector3();
const _vu = new THREE.Vector3();
const _vn = new THREE.Vector3();
const _va = new THREE.Vector3();
const _vb = new THREE.Vector3();
const _vc = new THREE.Vector3();

/**
 * Point `camera` from `eye` through the window pa (bottom-left), pb (bottom-right),
 * pc (top-left). Returns false when the eye is behind or on the window plane.
 */
export function setOffAxis(
  camera: PortalCamera,
  eye: THREE.Vector3,
  pa: THREE.Vector3,
  pb: THREE.Vector3,
  pc: THREE.Vector3,
  far: number,
  coordinateSystem: THREE.CoordinateSystem,
): boolean {
  _vr.subVectors(pb, pa).normalize();
  _vu.subVectors(pc, pa).normalize();
  _vn.crossVectors(_vr, _vu).normalize();
  _va.subVectors(pa, eye);
  _vb.subVectors(pb, eye);
  _vc.subVectors(pc, eye);
  const d = -_va.dot(_vn);
  if (d <= 1e-3) return false;
  const near = Math.max(0.02, d);
  const scale = near / d;
  const left = _vr.dot(_va) * scale;
  const right = _vr.dot(_vb) * scale;
  const bottom = _vu.dot(_va) * scale;
  const top = _vu.dot(_vc) * scale;
  camera.coordinateSystem = coordinateSystem;
  camera.projectionMatrix.makePerspective(left, right, top, bottom, near, far, coordinateSystem);
  camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
  camera.matrixWorld.makeBasis(_vr, _vu, _vn).setPosition(eye);
  camera.matrixWorldInverse.copy(camera.matrixWorld).invert();
  camera.matrixWorld.decompose(camera.position, camera.quaternion, camera.scale);
  return true;
}

const _corner = new THREE.Vector3();

/** World-space corner of a portal's aperture rectangle, in its local (x, y) units of half extents. */
export function portalCorner(frame: PortalFrame, sx: number, sy: number, out: THREE.Vector3): THREE.Vector3 {
  return out
    .set(sx * frame.halfWidth, sy * frame.halfHeight, 0)
    .applyQuaternion(frame.quaternion)
    .add(frame.position);
}

const _eye = new THREE.Vector3();
const _pa = new THREE.Vector3();
const _pb = new THREE.Vector3();
const _pc = new THREE.Vector3();

/**
 * Aim `camera` to show the view through `src` (as seen by `viewer`) out of `dst`.
 * The window is src's aperture carried over to dst, so the render maps onto src's surface UVs.
 */
export function aimPortalCamera(
  camera: PortalCamera,
  viewer: THREE.Vector3,
  src: PortalFrame,
  dst: PortalFrame,
  far: number,
  coordinateSystem: THREE.CoordinateSystem,
): boolean {
  transferPoint(viewer, src, dst, _eye);
  transferPoint(portalCorner(src, -1, -1, _corner), src, dst, _pa);
  transferPoint(portalCorner(src, 1, -1, _corner), src, dst, _pb);
  transferPoint(portalCorner(src, -1, 1, _corner), src, dst, _pc);
  return setOffAxis(camera, _eye, _pa, _pb, _pc, far, coordinateSystem);
}
