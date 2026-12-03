import * as THREE from "three";

/** The small inverse-kinematics kit the ambient creatures are posed with. */

const _dir = new THREE.Vector3();
const _root = new THREE.Vector3();
const _bend = new THREE.Vector3();
const _up = new THREE.Vector3(0, 1, 0);

/**
 * FABRIK: pose a chain so its last joint reaches for `target` while `joints[0]` stays put.
 * `lengths[i]` is the bone from joint i to joint i + 1. Solves in place, starting from the
 * pose the chain already has, so calling it every frame gives a chain that flows.
 */
export function solveFabrik(
  joints: THREE.Vector3[],
  lengths: readonly number[],
  target: THREE.Vector3,
  iterations = 4,
): void {
  const last = joints.length - 1;
  let total = 0;
  for (const length of lengths) total += length;
  _root.copy(joints[0]);

  if (_root.distanceTo(target) >= total) {
    // Out of reach: a straight line toward it.
    _dir.subVectors(target, _root).normalize();
    for (let i = 1; i <= last; i++) joints[i].copy(joints[i - 1]).addScaledVector(_dir, lengths[i - 1]);
    return;
  }
  for (let pass = 0; pass < iterations; pass++) {
    joints[last].copy(target);
    for (let i = last - 1; i >= 0; i--) {
      _dir.subVectors(joints[i], joints[i + 1]);
      if (_dir.lengthSq() < 1e-10) _dir.copy(_up);
      joints[i].copy(joints[i + 1]).addScaledVector(_dir.normalize(), lengths[i]);
    }
    joints[0].copy(_root);
    for (let i = 1; i <= last; i++) {
      _dir.subVectors(joints[i], joints[i - 1]);
      if (_dir.lengthSq() < 1e-10) _dir.copy(_up);
      joints[i].copy(joints[i - 1]).addScaledVector(_dir.normalize(), lengths[i - 1]);
    }
  }
}

/**
 * Two-bone IK: where the elbow of a limb from `root` toward `target` sits, bent toward `pole`.
 * A target out of reach gives a straight limb pointing at it.
 */
export function solveElbow(
  root: THREE.Vector3,
  target: THREE.Vector3,
  upper: number,
  lower: number,
  pole: THREE.Vector3,
  out: THREE.Vector3,
): THREE.Vector3 {
  _dir.subVectors(target, root);
  const reach = THREE.MathUtils.clamp(_dir.length(), Math.abs(upper - lower) + 1e-4, upper + lower - 1e-4);
  if (_dir.lengthSq() < 1e-10) _dir.copy(_up);
  _dir.normalize();
  const along = (upper * upper - lower * lower + reach * reach) / (2 * reach);
  const aside = Math.sqrt(Math.max(0, upper * upper - along * along));
  _bend.copy(pole).addScaledVector(_dir, -pole.dot(_dir));
  if (_bend.lengthSq() < 1e-8) _bend.set(_dir.y, -_dir.x, 0);
  return out.copy(root).addScaledVector(_dir, along).addScaledVector(_bend.normalize(), aside);
}

/** Lay a unit cylinder (height 1 along Y, radius 1) between two points as a limb of `radius`. */
export function setLimb(limb: THREE.Object3D, from: THREE.Vector3, to: THREE.Vector3, radius: number): void {
  _dir.subVectors(to, from);
  const length = _dir.length();
  limb.position.copy(from).addScaledVector(_dir, 0.5);
  limb.quaternion.setFromUnitVectors(_up, length > 1e-6 ? _dir.multiplyScalar(1 / length) : _dir.copy(_up));
  limb.scale.set(radius, Math.max(length, 1e-4), radius);
}

/** The launch velocity that carries a thrown thing from `from` to `to` in `seconds`. */
export function ballisticVelocity(
  from: THREE.Vector3,
  to: THREE.Vector3,
  seconds: number,
  gravity: number,
  out: THREE.Vector3,
): THREE.Vector3 {
  out.subVectors(to, from).multiplyScalar(1 / seconds);
  out.y += 0.5 * gravity * seconds;
  return out;
}
