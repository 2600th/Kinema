import type { LadderZone } from "@core/types";
import * as THREE from "three";
import { aimBone } from "./armReach";

/**
 * Procedural ladder climb: after the clip pose is applied, each hand and foot is placed on a
 * rung. A limb holds its rung while the body moves past it, then swings to the next one, hands
 * and feet alternating in diagonal pairs. The pose depends only on how high the hero is, so
 * climbing down runs the same cycle backwards and stopping holds it.
 *
 * The animation packs have no ladder clip. The hero's limbs are short for the rung spacing, so
 * a limb that cannot reach its rung stretches toward it.
 */
interface Limb {
  upper: THREE.Bone;
  lower: THREE.Bone;
  end: THREE.Bone;
  /** Where in the cycle this limb lets go of its rung: diagonal pairs share a phase. */
  phase: number;
  hand: boolean;
}

const BLEND_RATE = 12;
/** Part of each cycle a limb spends holding its rung. */
const HOLD = 0.6;
/** Height of the rung a limb is over, relative to its shoulder or hip, when its cycle starts. */
const HAND_REFERENCE = 0.04;
const FOOT_REFERENCE = -0.26;
/** Distance from the rung centres to a gripping hand and to an ankle (the toes are on the rung). */
const HAND_STANDOFF = 0.05;
const ANKLE_STANDOFF = 0.1;
/** How far a limb comes off the ladder mid-swing. */
const SWING_CLEARANCE = 0.06;
/** Hands and feet sit a little wider than the shoulders and hips. */
const HAND_SPREAD = 1.15;
const FOOT_SPREAD = 1.3;

const _root = new THREE.Vector3();
const _mid = new THREE.Vector3();
const _end = new THREE.Vector3();
const _target = new THREE.Vector3();
const _dir = new THREE.Vector3();
const _pole = new THREE.Vector3();
const _bend = new THREE.Vector3();
const _lateral = new THREE.Vector3();
const _up = new THREE.Vector3(0, 1, 0);

/**
 * The height a limb is at when the point it follows (a little above the shoulder, a little below
 * the hip) is at `reference`: it holds a rung for the first `HOLD` of each cycle, then swings up
 * to the next. `swing` runs 0..1 over that move and is 0 while holding.
 */
export function limbRung(
  reference: number,
  phase: number,
  firstRungY: number,
  rungSpacing: number,
): { height: number; swing: number } {
  const cycle = (reference - firstRungY) / rungSpacing + phase;
  const rung = Math.floor(cycle);
  const swing = THREE.MathUtils.smoothstep((cycle - rung - HOLD) / (1 - HOLD), 0, 1);
  return { height: firstRungY + rungSpacing * (rung + swing), swing };
}

export class LadderClimb {
  private readonly limbs: Limb[] = [];
  private ladder: LadderZone | null = null;
  private weight = 0;
  private target = 0;

  constructor(private readonly root: THREE.Object3D) {
    const bone = (name: string) => root.getObjectByName(name) as THREE.Bone | undefined;
    for (const [side, armPhase] of [
      ["r", 0],
      ["l", 0.5],
    ] as const) {
      const arm = [bone(`upperarm_${side}`), bone(`lowerarm_${side}`), bone(`hand_${side}`)];
      const leg = [bone(`thigh_${side}`), bone(`calf_${side}`), bone(`foot_${side}`)];
      if (arm[0] && arm[1] && arm[2]) {
        this.limbs.push({ upper: arm[0], lower: arm[1], end: arm[2], phase: armPhase, hand: true });
      }
      // A foot moves with the opposite hand.
      if (leg[0] && leg[1] && leg[2]) {
        this.limbs.push({ upper: leg[0], lower: leg[1], end: leg[2], phase: 0.5 - armPhase, hand: false });
      }
    }
  }

  /** The ladder being climbed, or null to blend back to the clip. */
  setLadder(ladder: LadderZone | null): void {
    if (ladder) this.ladder = ladder;
    else if (this.weight < 0.002) this.ladder = null;
    this.target = ladder ? 1 : 0;
  }

  apply(dt: number): void {
    this.weight += (this.target - this.weight) * (1 - Math.exp(-BLEND_RATE * dt));
    const ladder = this.ladder;
    if (!ladder || this.weight < 0.002) return;

    this.root.updateMatrixWorld(true);
    _lateral.crossVectors(_up, ladder.outward).normalize();
    for (const limb of this.limbs) this.place(limb, ladder);
  }

  private place(limb: Limb, ladder: LadderZone): void {
    limb.upper.getWorldPosition(_root);
    const firstRungY = ladder.foot.y + ladder.firstRung;
    const reference = _root.y + (limb.hand ? HAND_REFERENCE : FOOT_REFERENCE);
    const { height, swing } = limbRung(reference, limb.phase, firstRungY, ladder.rungSpacing);

    const side = _dir.subVectors(_root, ladder.foot).dot(_lateral) * (limb.hand ? HAND_SPREAD : FOOT_SPREAD);
    const standoff = (limb.hand ? HAND_STANDOFF : ANKLE_STANDOFF) + SWING_CLEARANCE * Math.sin(Math.PI * swing);
    _target
      .copy(ladder.foot)
      .addScaledVector(_lateral, side)
      .addScaledVector(ladder.outward, standoff)
      .setY(height + (limb.hand ? 0.02 : 0.05));

    // Elbows hang down and back; knees splay out to the side, clear of the rungs.
    if (limb.hand)
      _pole
        .copy(ladder.outward)
        .multiplyScalar(0.5)
        .addScaledVector(_lateral, Math.sign(side) * 0.4)
        .setY(-1);
    else _pole.copy(_lateral).multiplyScalar(Math.sign(side)).addScaledVector(ladder.outward, 0.35).setY(0.3);
    this.solve(limb, _target, _pole);
  }

  /** Two-bone IK: bend the limb toward `pole` so its end reaches `target`, or points at it. */
  private solve(limb: Limb, target: THREE.Vector3, pole: THREE.Vector3): void {
    const bend = _bend.copy(pole);
    limb.lower.getWorldPosition(_mid);
    limb.end.getWorldPosition(_end);
    const upperLength = _root.distanceTo(_mid);
    const lowerLength = _mid.distanceTo(_end);
    _dir.subVectors(target, _root);
    const distance = THREE.MathUtils.clamp(_dir.length(), 1e-4, (upperLength + lowerLength) * 0.999);
    _dir.normalize();
    const cos = THREE.MathUtils.clamp(
      (upperLength * upperLength + distance * distance - lowerLength * lowerLength) / (2 * upperLength * distance),
      -1,
      1,
    );
    // The joint between the two bones sits off the root-to-target line, on the pole's side.
    bend.addScaledVector(_dir, -bend.dot(_dir));
    if (bend.lengthSq() < 1e-8) return;
    bend.normalize();
    _mid
      .copy(_root)
      .addScaledVector(_dir, upperLength * cos)
      .addScaledVector(bend, upperLength * Math.sqrt(1 - cos * cos));
    _end.copy(_root).addScaledVector(_dir, distance);
    aimBone(limb.upper, limb.lower, _mid, this.weight);
    aimBone(limb.lower, limb.end, _end, this.weight);
  }
}
