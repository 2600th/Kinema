import * as THREE from "three";

/** What the ribbon needs from a tyre mark (see `TyreMark` in the vehicle module). */
export interface TyreMarkSample {
  wheel: number;
  position: THREE.Vector3;
  intensity: number;
}

/** Shortest stretch worth a new quad, and the longest a ribbon may bridge before starting afresh. */
const MIN_STEP = 0.12;
const MAX_GAP = 3;
/** Marks sit this far above the contact point so they do not fight the ground for depth. */
const LIFT = 0.02;

interface WheelTrail {
  active: boolean;
  seen: boolean;
  /** True once the trail has a trailing edge to join the next quad to. */
  hasEdge: boolean;
  last: THREE.Vector3;
  left: THREE.Vector3;
  right: THREE.Vector3;
  alpha: number;
  /** Index of the newest quad, so its leading edge can be faded out when the skid ends. */
  lastQuad: number;
}

const _step = new THREE.Vector3();
const _side = new THREE.Vector3();
const _up = new THREE.Vector3(0, 1, 0);
const _left = new THREE.Vector3();
const _right = new THREE.Vector3();

/**
 * Geometry for tyre marks: one flat ribbon per wheel, written a quad at a time into a fixed ring
 * of quads so the oldest marks are the ones overwritten. Per vertex it stores the position and
 * a `mark` triple: darkness (0..1), the time the quad was laid, and which edge it is (-1 / +1).
 */
export class TyreMarkRibbon {
  readonly geometry = new THREE.BufferGeometry();
  private readonly positions: Float32Array;
  private readonly marks: Float32Array;
  private readonly positionAttribute: THREE.BufferAttribute;
  private readonly markAttribute: THREE.BufferAttribute;
  private readonly trails: WheelTrail[] = [];
  private cursor = 0;
  private written = 0;

  constructor(
    readonly capacity = 1024,
    private readonly halfWidth = 0.13,
  ) {
    this.positions = new Float32Array(capacity * 4 * 3);
    this.marks = new Float32Array(capacity * 4 * 3);
    const index = new Uint16Array(capacity * 6);
    for (let quad = 0; quad < capacity; quad++) {
      const v = quad * 4;
      index.set([v, v + 2, v + 1, v + 1, v + 2, v + 3], quad * 6);
    }
    this.positionAttribute = new THREE.BufferAttribute(this.positions, 3).setUsage(THREE.DynamicDrawUsage);
    this.markAttribute = new THREE.BufferAttribute(this.marks, 3).setUsage(THREE.DynamicDrawUsage);
    this.geometry.setAttribute("position", this.positionAttribute);
    this.geometry.setAttribute("mark", this.markAttribute);
    this.geometry.setIndex(new THREE.BufferAttribute(index, 1));
  }

  /** Number of quads written since the last clear (capped at the capacity). */
  get quadCount(): number {
    return this.written;
  }

  /**
   * Lay this tick's marks. A wheel missing from the list has stopped skidding: its ribbon ends,
   * fading out over its last quad. `time` is the clock the material fades marks against.
   */
  lay(samples: readonly TyreMarkSample[], count: number, time: number): void {
    for (const trail of this.trails) trail.seen = false;
    let dirty = false;
    for (let i = 0; i < count; i++) {
      const sample = samples[i];
      const trail = this.trailFor(sample.wheel);
      trail.seen = true;
      if (!trail.active) {
        this.start(trail, sample.position);
        continue;
      }
      _step.subVectors(sample.position, trail.last);
      const length = _step.length();
      if (length < MIN_STEP) continue;
      _side.crossVectors(_up, _step);
      if (length > MAX_GAP || _side.lengthSq() < 1e-8) {
        this.start(trail, sample.position);
        continue;
      }
      _side.setLength(this.halfWidth);
      if (!trail.hasEdge) {
        trail.left.copy(trail.last).sub(_side);
        trail.right.copy(trail.last).add(_side);
        trail.left.y += LIFT;
        trail.right.y += LIFT;
      }
      _left.copy(sample.position).sub(_side);
      _right.copy(sample.position).add(_side);
      _left.y += LIFT;
      _right.y += LIFT;
      this.writeQuad(trail, _left, _right, sample.intensity, time);
      trail.left.copy(_left);
      trail.right.copy(_right);
      trail.last.copy(sample.position);
      trail.hasEdge = true;
      trail.alpha = sample.intensity;
      dirty = true;
    }
    for (const trail of this.trails) {
      if (!trail.active || trail.seen) continue;
      trail.active = false;
      if (trail.lastQuad >= 0) {
        // Taper the end: the leading edge of the newest quad goes clear.
        const m = trail.lastQuad * 12;
        this.marks[m + 6] = 0;
        this.marks[m + 9] = 0;
        dirty = true;
      }
    }
    if (dirty) {
      this.positionAttribute.needsUpdate = true;
      this.markAttribute.needsUpdate = true;
    }
  }

  /** Wipe every mark (a new level, a respawned vehicle). */
  clear(): void {
    this.positions.fill(0);
    this.marks.fill(0);
    this.cursor = 0;
    this.written = 0;
    for (const trail of this.trails) {
      trail.active = false;
      trail.lastQuad = -1;
    }
    this.positionAttribute.needsUpdate = true;
    this.markAttribute.needsUpdate = true;
  }

  dispose(): void {
    this.geometry.dispose();
  }

  private trailFor(wheel: number): WheelTrail {
    while (this.trails.length <= wheel) {
      this.trails.push({
        active: false,
        seen: false,
        hasEdge: false,
        last: new THREE.Vector3(),
        left: new THREE.Vector3(),
        right: new THREE.Vector3(),
        alpha: 0,
        lastQuad: -1,
      });
    }
    return this.trails[wheel];
  }

  private start(trail: WheelTrail, position: THREE.Vector3): void {
    trail.active = true;
    trail.hasEdge = false;
    trail.last.copy(position);
    // A ribbon fades in from clear over its first quad.
    trail.alpha = 0;
    trail.lastQuad = -1;
  }

  private writeQuad(
    trail: WheelTrail,
    left: THREE.Vector3,
    right: THREE.Vector3,
    intensity: number,
    time: number,
  ): void {
    const quad = this.cursor;
    this.cursor = (this.cursor + 1) % this.capacity;
    this.written = Math.min(this.capacity, this.written + 1);
    // The ring has come round: whichever trail owned this quad can no longer taper it.
    for (const other of this.trails) if (other.lastQuad === quad) other.lastQuad = -1;
    const p = quad * 12;
    trail.left.toArray(this.positions, p);
    trail.right.toArray(this.positions, p + 3);
    left.toArray(this.positions, p + 6);
    right.toArray(this.positions, p + 9);
    const m = quad * 12;
    this.marks.set([trail.alpha, time, -1, trail.alpha, time, 1, intensity, time, -1, intensity, time, 1], m);
    trail.lastQuad = quad;
  }
}
