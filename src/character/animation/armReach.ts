import * as THREE from "three";

/**
 * Procedural reach: after the clip pose is applied, bend both arms so the hands meet a
 * world-space grip point (a rope overhead). The clip set has no hanging animation, so this
 * turns any airborne pose into a convincing two-handed hang. Two CCD passes over the
 * upper/lower arm are plenty for a target this close; a weight eases it in and out.
 */
interface ArmChain {
  upper: THREE.Bone;
  lower: THREE.Bone;
  hand: THREE.Bone;
  /** Hand target offset from the grip, up the rope (hand over hand). */
  lift: number;
}

const BLEND_RATE = 12;
const PASSES = 2;

const _bonePos = new THREE.Vector3();
const _handPos = new THREE.Vector3();
const _toHand = new THREE.Vector3();
const _toTarget = new THREE.Vector3();
const _goal = new THREE.Vector3();
const _swing = new THREE.Quaternion();
const _world = new THREE.Quaternion();
const _parent = new THREE.Quaternion();
const _identity = new THREE.Quaternion();

export class ArmReach {
  private readonly chains: ArmChain[] = [];
  private readonly target = new THREE.Vector3();
  private hasTarget = false;
  private weight = 0;

  constructor(private readonly root: THREE.Object3D) {
    for (const [side, lift] of [
      ["r", 0],
      ["l", 0.1],
    ] as const) {
      const upper = root.getObjectByName(`upperarm_${side}`) as THREE.Bone | undefined;
      const lower = root.getObjectByName(`lowerarm_${side}`) as THREE.Bone | undefined;
      const hand = root.getObjectByName(`hand_${side}`) as THREE.Bone | undefined;
      if (upper && lower && hand) this.chains.push({ upper, lower, hand, lift });
    }
  }

  /** World-space grip point, or null to blend back to the clip. */
  setTarget(target: THREE.Vector3 | null): void {
    this.hasTarget = target !== null;
    if (target) this.target.copy(target);
  }

  apply(dt: number): void {
    const goal = this.hasTarget ? 1 : 0;
    this.weight += (goal - this.weight) * (1 - Math.exp(-BLEND_RATE * dt));
    if (this.weight < 0.002 || this.chains.length === 0) return;

    this.root.updateMatrixWorld(true);
    for (const chain of this.chains) {
      _goal.copy(this.target).setY(this.target.y + chain.lift);
      for (let pass = 0; pass < PASSES; pass++) {
        aimBone(chain.lower, chain.hand, _goal, this.weight);
        aimBone(chain.upper, chain.hand, _goal, this.weight);
      }
    }
  }
}

/** Rotate `bone` so that `effector`, a bone further down the chain, swings toward `goal`, by `weight`. */
export function aimBone(bone: THREE.Bone, effector: THREE.Bone, goal: THREE.Vector3, weight: number): void {
  bone.getWorldPosition(_bonePos);
  effector.getWorldPosition(_handPos);
  _toHand.subVectors(_handPos, _bonePos);
  _toTarget.subVectors(goal, _bonePos);
  if (_toHand.lengthSq() < 1e-8 || _toTarget.lengthSq() < 1e-8) return;
  _swing.setFromUnitVectors(_toHand.normalize(), _toTarget.normalize());
  _swing.slerp(_identity, 1 - weight);
  bone.getWorldQuaternion(_world);
  _world.premultiply(_swing);
  if (bone.parent) {
    bone.parent.getWorldQuaternion(_parent);
    _world.premultiply(_parent.invert());
  }
  bone.quaternion.copy(_world);
  bone.updateMatrixWorld(true);
}
