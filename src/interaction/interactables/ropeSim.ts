import * as THREE from "three";

/**
 * Rope swing math, kept free of Rapier and the scene so it can be unit-tested.
 *
 * The hero swings as a spherical pendulum on a massless rope: the grip point moves on a
 * sphere of radius `length` around the anchor, gravity and the player's pump accelerate it
 * along the sphere, and a cone limit keeps it from looping over the top. The visible rope is
 * a separate Verlet chain that pins one node to the grip, so the art follows the swing
 * without its own mass dragging on the hero.
 */

export interface PendulumState {
  /** World position of the hands on the rope. */
  grip: THREE.Vector3;
  /** Velocity of the grip point (m/s). */
  velocity: THREE.Vector3;
}

export interface PendulumOptions {
  /** Downward gravity (m/s²). */
  gravity: number;
  /** Tangential acceleration while the player pushes (m/s²). */
  pump: number;
  /** Linear damping (1/s): air drag that lets a released swing settle. */
  damping: number;
  /** Largest angle from straight down the grip may reach (radians). */
  maxAngle: number;
}

export const DEFAULT_PENDULUM: PendulumOptions = {
  gravity: 9.81,
  pump: 7.5,
  damping: 0.35,
  maxAngle: THREE.MathUtils.degToRad(68),
};

const _accel = new THREE.Vector3();
const _radial = new THREE.Vector3();
const _next = new THREE.Vector3();
const _down = new THREE.Vector3(0, -1, 0);

/**
 * Advance the pendulum one step. `pumpDirection` is the player's desired horizontal push
 * (unit length, or zero for none); only its component along the swing sphere acts.
 */
export function stepPendulum(
  state: PendulumState,
  anchor: THREE.Vector3,
  length: number,
  pumpDirection: THREE.Vector3,
  dt: number,
  options: PendulumOptions = DEFAULT_PENDULUM,
): void {
  _radial.subVectors(state.grip, anchor);
  if (_radial.lengthSq() < 1e-8) _radial.set(0, -1, 0);
  _radial.normalize();

  _accel.set(0, -options.gravity, 0).addScaledVector(pumpDirection, options.pump);
  // Only the tangential part moves the grip; the rope takes the radial part.
  _accel.addScaledVector(_radial, -_accel.dot(_radial));
  state.velocity.addScaledVector(_accel, dt);
  state.velocity.multiplyScalar(Math.exp(-options.damping * dt));

  _next.copy(state.grip).addScaledVector(state.velocity, dt).sub(anchor);
  if (_next.lengthSq() < 1e-8) _next.copy(_radial);
  _next.normalize();

  // Cone limit: past maxAngle the grip is held on the rim and stops swinging outward.
  const angle = _next.angleTo(_down);
  if (angle > options.maxAngle) {
    const axis = _accel.crossVectors(_down, _next);
    if (axis.lengthSq() > 1e-10) {
      _next.copy(_down).applyAxisAngle(axis.normalize(), options.maxAngle);
    }
  }

  const previous = _accel.copy(state.grip);
  state.grip.copy(anchor).addScaledVector(_next, length);
  // Velocity from the constrained move keeps it tangential and drops the outward part at the rim.
  state.velocity.subVectors(state.grip, previous).divideScalar(Math.max(dt, 1e-6));
}

/** Position-based (Verlet) chain from a fixed anchor, used for the rope's look. */
export class VerletRope {
  readonly positions: THREE.Vector3[] = [];
  private readonly previous: THREE.Vector3[] = [];
  readonly segmentLength: number;

  constructor(
    readonly anchor: THREE.Vector3,
    readonly length: number,
    readonly nodeCount: number,
  ) {
    this.segmentLength = length / (nodeCount - 1);
    for (let i = 0; i < nodeCount; i++) {
      const p = new THREE.Vector3(anchor.x, anchor.y - this.segmentLength * i, anchor.z);
      this.positions.push(p);
      this.previous.push(p.clone());
    }
  }

  /**
   * Integrate and relax the chain. When `pinIndex` is given, that node (fractional index:
   * the grip may sit between nodes) is held at `pinPosition` and the nodes above it are
   * pulled taut toward the anchor.
   */
  step(dt: number, gravity: number, damping: number, pinIndex?: number, pinPosition?: THREE.Vector3): void {
    const keep = Math.exp(-damping * dt);
    const drop = gravity * dt * dt;
    for (let i = 1; i < this.nodeCount; i++) {
      const p = this.positions[i];
      const prev = this.previous[i];
      const vx = (p.x - prev.x) * keep;
      const vy = (p.y - prev.y) * keep;
      const vz = (p.z - prev.z) * keep;
      prev.copy(p);
      p.set(p.x + vx, p.y + vy - drop, p.z + vz);
    }

    const pinned = pinIndex !== undefined && pinPosition ? Math.round(pinIndex) : -1;
    for (let iteration = 0; iteration < 14; iteration++) {
      this.positions[0].copy(this.anchor);
      if (pinned > 0 && pinPosition) this.pinTaut(pinned, pinPosition);
      for (let i = 0; i < this.nodeCount - 1; i++) {
        // Segments above the pin are already laid taut; the anchor and the pin never move.
        if (i < pinned) continue;
        this.relax(i, i === 0 || i === pinned);
      }
    }
    this.positions[0].copy(this.anchor);
    if (pinned > 0 && pinPosition) this.pinTaut(pinned, pinPosition);
  }

  /** Lay the nodes from the anchor to the pin on a straight line: a held rope is taut. */
  private pinTaut(pinned: number, pinPosition: THREE.Vector3): void {
    for (let i = 1; i <= pinned; i++) {
      this.positions[i].lerpVectors(this.anchor, pinPosition, i / pinned);
    }
  }

  /** Restore one segment to its rest length; `fixedA` keeps node i in place. */
  private relax(i: number, fixedA: boolean): void {
    const a = this.positions[i];
    const b = this.positions[i + 1];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const dz = b.z - a.z;
    const distance = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1e-6;
    const error = (distance - this.segmentLength) / distance;
    if (fixedA) {
      b.set(b.x - dx * error, b.y - dy * error, b.z - dz * error);
    } else {
      const half = error * 0.5;
      a.set(a.x + dx * half, a.y + dy * half, a.z + dz * half);
      b.set(b.x - dx * half, b.y - dy * half, b.z - dz * half);
    }
  }

  /** Give every free node a velocity (e.g. the hero's swing when letting go). */
  addVelocity(velocity: THREE.Vector3, dt: number, fromIndex = 1): void {
    for (let i = Math.max(1, fromIndex); i < this.nodeCount; i++) {
      this.previous[i].addScaledVector(velocity, -dt);
    }
  }
}
