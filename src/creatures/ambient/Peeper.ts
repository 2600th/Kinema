import { paint, paintedMesh } from "@level/style/paint";
import { createStarGeometry } from "@level/style/starGeometry";
import { TOY_PALETTE } from "@level/style/toyStyle";
import * as THREE from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { solveFabrik } from "./ik";

/**
 * A jack-in-the-box that minds its own business until the hero comes by: the lid flips, a
 * head springs out on a beaded neck and cranes to watch them pass, bouncing when they jump.
 * The neck is a FABRIK chain reaching for a point near the hero, so it bends like a real one.
 */

/** The hero wakes a box inside this range; it goes back to sleep outside the larger one. */
export const PEEPER_WAKE_RANGE = 8;
export const PEEPER_SLEEP_RANGE = 11;
/** Neck beads between the box and the head. */
export const PEEPER_BEADS = 6;

const BOX = 0.8;
const BOX_HEIGHT = 0.7;
const SEGMENT = 0.29;
/** Neck length as a multiple of the straight-line reach. */
const SLACK = 1.14;
const POP_STIFFNESS = 90;
const POP_DAMPING = 8.5;
const MAX_STEP = 1 / 30;

export interface PeeperState {
  awake: boolean;
  /** 0 packed in the box, 1 fully out; overshoots as it springs. */
  extend: number;
  extendVelocity: number;
  /** 0..1: how thrilled it is (the hero is jumping about nearby). */
  excitement: number;
}

export interface PeeperSenses {
  /** Horizontal distance to the hero. */
  distance: number;
  heroAirborne: boolean;
}

export function createPeeperState(): PeeperState {
  return { awake: false, extend: 0, extendVelocity: 0, excitement: 0 };
}

/** Advance the box's mood and its pop-up spring. */
export function stepPeeper(state: PeeperState, senses: PeeperSenses, dt: number): void {
  const step = Math.min(dt, MAX_STEP);
  if (!state.awake && senses.distance < PEEPER_WAKE_RANGE) state.awake = true;
  else if (state.awake && senses.distance > PEEPER_SLEEP_RANGE) state.awake = false;

  const goal = state.awake ? 1 : 0;
  state.extendVelocity += ((goal - state.extend) * POP_STIFFNESS - state.extendVelocity * POP_DAMPING) * step;
  state.extend = THREE.MathUtils.clamp(state.extend + state.extendVelocity * step, 0, 1.3);
  if (state.extend === 0 && state.extendVelocity < 0) state.extendVelocity = 0;

  const thrilled = state.awake && senses.heroAirborne && senses.distance < 6;
  state.excitement = THREE.MathUtils.damp(state.excitement, thrilled ? 1 : 0, thrilled ? 10 : 3, step);
}

const _desired = new THREE.Vector3();
const _aim = new THREE.Vector3();
const _neckBase = new THREE.Vector3(0, BOX_HEIGHT - 0.2, 0);
const _packed = new THREE.Vector3(0, BOX_HEIGHT - 0.25, 0);
const _reach = new THREE.Vector3();

export class Peeper {
  /** Stands on the ground; never turns, so its own space is world space moved. */
  readonly root = new THREE.Group();
  readonly state = createPeeperState();
  /** Neck joints in the root's space: the first is in the box, the last carries the head. */
  readonly joints: THREE.Vector3[] = Array.from({ length: PEEPER_BEADS + 2 }, () => _packed.clone());
  readonly beadColors: readonly [number, number];
  private readonly lengths: number[] = Array(PEEPER_BEADS + 1).fill(SEGMENT);
  private readonly lid = new THREE.Group();
  private readonly head: THREE.Mesh;
  private readonly target = _packed.clone();
  private readonly phase: number;

  constructor(color: number, accent: number, index: number) {
    this.root.name = `Ambient_Peeper${index}`;
    this.phase = index * 1.7;
    this.beadColors = [color, TOY_PALETTE.white];

    const half = BOX / 2;
    const star = createStarGeometry(0.2, 0.03);
    this.root.add(
      paintedMesh(
        [
          paint(new RoundedBoxGeometry(BOX, BOX_HEIGHT, BOX, 3, 0.07).translate(0, BOX_HEIGHT / 2, 0), color),
          paint(
            new THREE.BoxGeometry(BOX * 0.78, 0.02, BOX * 0.78).translate(0, BOX_HEIGHT + 0.002, 0),
            TOY_PALETTE.charcoal,
          ),
          paint(star.clone().translate(0, BOX_HEIGHT / 2, half + 0.005), accent),
          paint(
            star
              .clone()
              .rotateY(Math.PI)
              .translate(0, BOX_HEIGHT / 2, -half - 0.005),
            accent,
          ),
          paint(
            star
              .clone()
              .rotateY(Math.PI / 2)
              .translate(half + 0.005, BOX_HEIGHT / 2, 0),
            accent,
          ),
          paint(star.rotateY(-Math.PI / 2).translate(-half - 0.005, BOX_HEIGHT / 2, 0), accent),
        ],
        "PeeperBox",
      ),
    );
    // The lid hinges on the back edge.
    this.lid.position.set(0, BOX_HEIGHT + 0.01, -half);
    this.lid.add(
      paintedMesh(
        [
          paint(new RoundedBoxGeometry(BOX + 0.06, 0.1, BOX + 0.06, 2, 0.04).translate(0, 0.05, half), accent),
          paint(new THREE.SphereGeometry(0.07, 12, 8).translate(0, 0.13, half), TOY_PALETTE.white),
        ],
        "PeeperLid",
      ),
    );
    this.root.add(this.lid);

    this.head = paintedMesh(
      [
        paint(new THREE.SphereGeometry(0.27, 24, 18), TOY_PALETTE.cream),
        ...[-1, 1].flatMap((side) => [
          paint(new THREE.SphereGeometry(0.085, 14, 10).translate(side * 0.105, 0.05, 0.21), TOY_PALETTE.white),
          paint(new THREE.SphereGeometry(0.045, 12, 8).translate(side * 0.105, 0.05, 0.275), TOY_PALETTE.charcoal),
          paint(
            new THREE.SphereGeometry(0.06, 12, 8).scale(1, 0.6, 0.4).translate(side * 0.19, -0.06, 0.19),
            TOY_PALETTE.bubblegum,
          ),
        ]),
        paint(new THREE.SphereGeometry(0.055, 12, 8).translate(0, -0.03, 0.27), TOY_PALETTE.coral),
        // A party hat with a pom-pom.
        paint(new THREE.ConeGeometry(0.17, 0.34, 18).translate(0, 0.38, -0.02), color),
        paint(new THREE.SphereGeometry(0.055, 12, 8).translate(0, 0.56, -0.02), accent),
      ],
      "PeeperHead",
    );
    this.root.add(this.head);
    this.pose(null);
  }

  /** `heroHead` is in world space. */
  update(dt: number, time: number, heroHead: THREE.Vector3, senses: PeeperSenses): void {
    stepPeeper(this.state, senses, dt);
    const { awake, extend, excitement } = this.state;
    if (awake) {
      // Crane toward the hero, stopping short of their face.
      _aim.copy(heroHead).sub(this.root.position).sub(_neckBase);
      const stretch = THREE.MathUtils.clamp(_aim.length() - 1.1, 1, 1.7);
      _desired.copy(_neckBase).addScaledVector(_aim.normalize(), stretch);
      _desired.y = Math.max(_desired.y, BOX_HEIGHT + 0.45) + Math.abs(Math.sin(time * 10)) * 0.22 * excitement;
      _desired.x += Math.sin(time * 1.3 + this.phase) * 0.06;
    } else {
      _desired.copy(_packed);
    }
    this.target.lerp(_desired, 1 - Math.exp(-9 * Math.min(dt, MAX_STEP)));
    this.pose(awake || extend > 0.05 ? heroHead : null);
  }

  private pose(lookAt: THREE.Vector3 | null): void {
    const out = Math.min(this.state.extend, 1.15);
    this.lid.rotation.x = -Math.min(out, 1) * 1.9;
    _reach.lerpVectors(_packed, this.target, Math.min(out, 1));
    // The neck is a spring: it stretches to the reach with a little slack, which is what lets
    // it arch instead of running in a straight line or looping back on itself.
    const segment = Math.min(SEGMENT, Math.max(0.01, (_reach.distanceTo(_packed) * SLACK) / this.lengths.length));
    for (let i = 0; i < this.lengths.length; i++) this.lengths[i] = segment;
    this.joints[0].copy(_packed);
    // A slight lift before solving keeps that arch upward, out of the box.
    for (let i = 1; i < this.joints.length; i++) this.joints[i].y += 0.03;
    solveFabrik(this.joints, this.lengths, _reach, 3);
    for (const joint of this.joints) joint.y = Math.max(joint.y, _packed.y);

    this.head.visible = out > 0.04;
    this.head.position.copy(this.joints[this.joints.length - 1]);
    this.head.scale.setScalar(THREE.MathUtils.clamp(out * 1.5, 0.001, 1));
    if (lookAt) this.head.lookAt(lookAt);
  }
}
