import * as THREE from "three";

/**
 * Portal geometry helpers. A portal is a frame whose local +Z is the facing normal (the side you
 * enter from and exit to), +X is right and +Y is up when seen from the front. Passing through
 * portal A and out of portal B maps A's local space onto B's with a half turn about Y, so
 * "in through the front of A" becomes "out of the front of B" and momentum is preserved.
 */
export interface PortalFrame {
  position: THREE.Vector3;
  quaternion: THREE.Quaternion;
  /** Aperture half extents (ellipse radii) in metres. */
  halfWidth: number;
  halfHeight: number;
}

const HALF_TURN = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI);
const _q = new THREE.Quaternion();
const _inv = new THREE.Quaternion();
const _v = new THREE.Vector3();

/** Rotation that carries directions through src and out of dst. */
export function portalRotation(src: PortalFrame, dst: PortalFrame, out = new THREE.Quaternion()): THREE.Quaternion {
  // world -> src local -> half turn -> dst world
  return out.copy(dst.quaternion).multiply(HALF_TURN).multiply(_inv.copy(src.quaternion).invert());
}

export function transferPoint(
  point: THREE.Vector3,
  src: PortalFrame,
  dst: PortalFrame,
  out = new THREE.Vector3(),
): THREE.Vector3 {
  const rotation = portalRotation(src, dst, _q);
  return out.copy(point).sub(src.position).applyQuaternion(rotation).add(dst.position);
}

export function transferDirection(
  direction: THREE.Vector3,
  src: PortalFrame,
  dst: PortalFrame,
  out = new THREE.Vector3(),
): THREE.Vector3 {
  return out.copy(direction).applyQuaternion(portalRotation(src, dst, _q));
}

export function portalNormal(frame: PortalFrame, out = new THREE.Vector3()): THREE.Vector3 {
  return out.set(0, 0, 1).applyQuaternion(frame.quaternion);
}

/** Signed distance from the portal plane: positive in front, negative behind. */
export function signedDistance(point: THREE.Vector3, frame: PortalFrame): number {
  return _v.copy(point).sub(frame.position).dot(portalNormal(frame, new THREE.Vector3()));
}

/** Whether a point's projection onto the portal plane lies inside the elliptical aperture. */
export function withinAperture(point: THREE.Vector3, frame: PortalFrame, margin = 0): boolean {
  _v.copy(point).sub(frame.position).applyQuaternion(_inv.copy(frame.quaternion).invert());
  const x = _v.x / Math.max(1e-3, frame.halfWidth - margin);
  const y = _v.y / Math.max(1e-3, frame.halfHeight - margin);
  return x * x + y * y <= 1;
}

/**
 * Did a body move from in front of the portal to behind it through the aperture this step?
 * `prev`/`curr` are the tracked point (for the player, the capsule centre or feet).
 */
export function crossedPortal(prev: THREE.Vector3, curr: THREE.Vector3, frame: PortalFrame): boolean {
  const d0 = signedDistance(prev, frame);
  const d1 = signedDistance(curr, frame);
  if (!(d0 > 0 && d1 <= 0)) return false;
  // Test the aperture where the segment actually pierces the plane.
  const t = d0 / (d0 - d1);
  const hit = new THREE.Vector3().lerpVectors(prev, curr, t);
  return withinAperture(hit, frame);
}

/** Change in heading (radians about +Y) for something that turns from `dirBefore` to `dirAfter`. */
export function yawDelta(dirBefore: THREE.Vector3, dirAfter: THREE.Vector3): number {
  if (Math.hypot(dirBefore.x, dirBefore.z) < 1e-4 || Math.hypot(dirAfter.x, dirAfter.z) < 1e-4) return 0;
  const before = Math.atan2(dirBefore.x, dirBefore.z);
  const after = Math.atan2(dirAfter.x, dirAfter.z);
  return Math.atan2(Math.sin(after - before), Math.cos(after - before));
}
