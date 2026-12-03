import { paint, paintedMesh } from "@level/style/paint";
import { TOY_PALETTE } from "@level/style/toyStyle";
import * as THREE from "three";
import { setLimb, solveElbow } from "./ik";

/**
 * A toy monkey that hangs from a branch by one arm and lobs coconuts at the hero for fun.
 * The hanging arm is two-bone IK from the swinging shoulder to the branch, and the throwing arm
 * is IK to a hand that winds up and lets fly, so nothing here is a baked animation.
 */

/** The monkey throws while the hero is between these ranges; closer, it just hoots and swings. */
export const MONKEY_MIN_RANGE = 3.5;
export const MONKEY_MAX_RANGE = 14;
const WINDUP_SECONDS = 0.55;
const FOLLOW_SECONDS = 0.35;
const RELOAD_SECONDS = 1.1;
const COOLDOWN_SECONDS = 3.2;

const FUR = 0xb9825a;
const HANG = 0.5;
const UPPER = 0.25;
const LOWER = 0.25;
const ARM_RADIUS = 0.045;
export const COCONUT_RADIUS = 0.16;

export type MonkeyPhase = "idle" | "windup" | "follow" | "reload";

export interface MonkeyState {
  phase: MonkeyPhase;
  /** Seconds left in the current phase. */
  timer: number;
  cooldown: number;
}

export function createMonkeyState(): MonkeyState {
  return { phase: "idle", timer: 0, cooldown: 1.2 };
}

/** Advance the throw cycle. Returns true on the frame the coconut leaves the hand. */
export function stepMonkey(state: MonkeyState, heroDistance: number, dt: number): boolean {
  switch (state.phase) {
    case "idle":
      state.cooldown = Math.max(0, state.cooldown - dt);
      if (state.cooldown === 0 && heroDistance >= MONKEY_MIN_RANGE && heroDistance <= MONKEY_MAX_RANGE) {
        state.phase = "windup";
        state.timer = WINDUP_SECONDS;
      }
      return false;
    case "windup":
      state.timer -= dt;
      if (state.timer > 0) return false;
      state.phase = "follow";
      state.timer = FOLLOW_SECONDS;
      return true;
    case "follow":
      state.timer -= dt;
      if (state.timer <= 0) {
        state.phase = "reload";
        state.timer = RELOAD_SECONDS;
      }
      return false;
    default:
      state.timer -= dt;
      if (state.timer <= 0) {
        state.phase = "idle";
        state.cooldown = COOLDOWN_SECONDS;
      }
      return false;
  }
}

/** A coconut: brown, with the three dark eyes on one end. */
export function createCoconutGeometry(): THREE.BufferGeometry[] {
  return [
    paint(new THREE.SphereGeometry(COCONUT_RADIUS, 16, 12), 0x8a5a3c),
    ...[0, 1, 2].map((i) => {
      const angle = (i / 3) * Math.PI * 2;
      return paint(
        new THREE.SphereGeometry(0.03, 8, 6).translate(
          Math.cos(angle) * 0.06,
          COCONUT_RADIUS - 0.015,
          Math.sin(angle) * 0.06,
        ),
        0x4a2f20,
      );
    }),
  ];
}

// Hand targets of the throwing arm in the body's space: at rest, wound up, and let go.
const HAND_REST = new THREE.Vector3(0.24, -0.04, 0.16);
const HAND_BACK = new THREE.Vector3(0.3, 0.4, -0.2);
const HAND_FORWARD = new THREE.Vector3(0.16, 0.24, 0.44);
const SHOULDER = new THREE.Vector3(0.17, 0.14, 0);

const _shoulder = new THREE.Vector3();
const _elbow = new THREE.Vector3();
const _hand = new THREE.Vector3();
const _pole = new THREE.Vector3();
const _reach = new THREE.Vector3();

export class TreeMonkey {
  /** Stands at the foot of the tree; never turns. */
  readonly root = new THREE.Group();
  readonly state = createMonkeyState();
  /** Where the coconut leaves the hand, in world space (valid after update). */
  readonly handWorld = new THREE.Vector3();
  private readonly body = new THREE.Group();
  private readonly head: THREE.Mesh;
  private readonly tail: THREE.Mesh;
  private readonly legs: THREE.Mesh[] = [];
  private readonly limbs: THREE.Mesh[] = [];
  private readonly coconut: THREE.Mesh;
  private readonly grip = new THREE.Vector3();
  private readonly phase: number;
  private yaw = 0;
  private fuss = 0;

  /** `treeHeight` is the lollipop tree's; the branch is added to it here. */
  constructor(treeHeight: number, index: number) {
    this.root.name = `Ambient_Monkey${index}`;
    this.phase = index * 2.1;
    const branchY = treeHeight * 0.47;
    const branchLength = 0.95;
    this.grip.set(0, branchY - 0.05, branchLength - 0.15);
    this.root.add(
      paintedMesh(
        [
          paint(
            new THREE.CylinderGeometry(0.05, 0.07, branchLength, 8)
              .rotateX(Math.PI / 2)
              .translate(0, branchY, branchLength / 2),
            FUR,
          ),
          paint(
            new THREE.SphereGeometry(0.16, 12, 8).scale(1, 0.7, 1).translate(0, branchY + 0.06, branchLength),
            TOY_PALETTE.lime,
          ),
        ],
        "MonkeyBranch",
      ),
    );

    this.body.add(
      paintedMesh(
        [
          paint(new THREE.SphereGeometry(1, 18, 14).scale(0.17, 0.2, 0.15), FUR),
          paint(
            new THREE.SphereGeometry(1, 14, 10).scale(0.12, 0.14, 0.06).translate(0, -0.02, 0.11),
            TOY_PALETTE.cream,
          ),
        ],
        "MonkeyBody",
      ),
    );
    this.head = paintedMesh(
      [
        paint(new THREE.SphereGeometry(0.16, 20, 14), FUR),
        paint(new THREE.SphereGeometry(1, 14, 10).scale(0.12, 0.1, 0.07).translate(0, -0.03, 0.11), TOY_PALETTE.peach),
        ...[-1, 1].flatMap((side) => [
          paint(
            new THREE.SphereGeometry(0.065, 12, 8).scale(1, 1, 0.5).translate(side * 0.16, 0.03, 0),
            TOY_PALETTE.peach,
          ),
          paint(new THREE.SphereGeometry(0.03, 10, 8).translate(side * 0.055, 0.03, 0.145), TOY_PALETTE.charcoal),
        ]),
        paint(new THREE.SphereGeometry(0.022, 8, 6).translate(0, -0.03, 0.18), TOY_PALETTE.charcoal),
      ],
      "MonkeyHead",
    );
    this.head.position.set(0, 0.3, 0.03);
    // The tail curls up behind.
    const curl = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(0, -0.06, -0.18),
      new THREE.Vector3(0, 0.08, -0.32),
      new THREE.Vector3(0, 0.24, -0.3),
      new THREE.Vector3(0, 0.26, -0.2),
    ]);
    this.tail = paintedMesh([paint(new THREE.TubeGeometry(curl, 16, 0.028, 6), FUR)], "MonkeyTail");
    this.tail.position.set(0, -0.14, -0.1);
    this.body.add(this.head, this.tail);
    for (const side of [-1, 1]) {
      const leg = paintedMesh(
        [
          paint(new THREE.CylinderGeometry(0.045, 0.04, 0.22, 8).translate(0, -0.11, 0), FUR),
          paint(new THREE.SphereGeometry(0.06, 10, 8).scale(1, 0.7, 1.3).translate(0, -0.23, 0.02), TOY_PALETTE.peach),
        ],
        "MonkeyLeg",
      );
      leg.position.set(side * 0.085, -0.15, 0);
      this.legs.push(leg);
      this.body.add(leg);
    }
    this.root.add(this.body);

    // Four arm bones and two hands, laid between joints every frame.
    const bone = new THREE.CylinderGeometry(1, 1, 1, 8);
    for (let i = 0; i < 4; i++) {
      const limb = paintedMesh([paint(bone.clone(), FUR)], "MonkeyArm");
      this.limbs.push(limb);
      this.root.add(limb);
    }
    this.coconut = paintedMesh(createCoconutGeometry(), "MonkeyCoconut");
    this.root.add(this.coconut);
    this.update(0, 0, null, Number.POSITIVE_INFINITY);
  }

  /** `hero` is in world space. Returns true on the frame a coconut is thrown from `handWorld`. */
  update(dt: number, time: number, hero: THREE.Vector3 | null, heroDistance: number): boolean {
    const threw = stepMonkey(this.state, heroDistance, dt);
    const near = heroDistance < MONKEY_MAX_RANGE;
    this.fuss = THREE.MathUtils.damp(this.fuss, heroDistance < MONKEY_MIN_RANGE ? 1 : 0, 4, dt);

    // The body is a pendulum under the grip; it swings wider when the hero is right below.
    const swing = Math.sin(time * (2.1 + this.fuss * 2.2) + this.phase) * (0.16 + this.fuss * 0.3);
    this.body.position.set(this.grip.x + Math.sin(swing) * HANG, this.grip.y - Math.cos(swing) * HANG, this.grip.z);
    if (hero && near) {
      const want = Math.atan2(hero.x - this.root.position.x, hero.z - this.root.position.z);
      this.yaw += Math.atan2(Math.sin(want - this.yaw), Math.cos(want - this.yaw)) * (1 - Math.exp(-6 * dt));
    }
    this.body.rotation.set(0, this.yaw, swing * 0.6);
    this.head.rotation.set(near ? -0.25 + Math.sin(time * 3) * 0.05 : 0.1, 0, Math.sin(time * 1.7 + this.phase) * 0.12);
    this.tail.rotation.x = Math.sin(time * 2.4 + this.phase) * 0.25;
    this.legs.forEach((leg, i) => {
      leg.rotation.z = -swing * 1.1;
      leg.rotation.x = Math.sin(time * 4 + i * Math.PI) * 0.25 * (0.3 + this.fuss);
    });
    this.body.updateMatrix();

    // Hanging arm: from its shoulder up to the branch, elbow bent outward.
    _shoulder.set(-SHOULDER.x, SHOULDER.y, SHOULDER.z).applyMatrix4(this.body.matrix);
    _pole.set(-1, 0.2, 0).transformDirection(this.body.matrix);
    solveElbow(_shoulder, this.grip, UPPER, LOWER, _pole, _elbow);
    setLimb(this.limbs[0], _shoulder, _elbow, ARM_RADIUS);
    setLimb(this.limbs[1], _elbow, this.grip, ARM_RADIUS);

    // Throwing arm: the hand follows the throw, and the arm is solved to it.
    const { phase, timer } = this.state;
    if (phase === "windup")
      _hand.lerpVectors(HAND_REST, HAND_BACK, THREE.MathUtils.smoothstep(1 - timer / WINDUP_SECONDS, 0, 1));
    else if (phase === "follow")
      _hand.lerpVectors(HAND_BACK, HAND_FORWARD, Math.min(1, (1 - timer / FOLLOW_SECONDS) * 2.5));
    else if (phase === "reload")
      _hand.lerpVectors(HAND_FORWARD, HAND_REST, THREE.MathUtils.smoothstep(1 - timer / RELOAD_SECONDS, 0, 0.6));
    else _hand.copy(HAND_REST);
    _hand.applyMatrix4(this.body.matrix);
    _shoulder.copy(SHOULDER).applyMatrix4(this.body.matrix);
    _pole.set(1, -0.6, -0.2).transformDirection(this.body.matrix);
    solveElbow(_shoulder, _hand, UPPER, LOWER, _pole, _elbow);
    // A hand out of reach stops at the end of the arm.
    _reach.subVectors(_hand, _elbow).setLength(LOWER).add(_elbow);
    setLimb(this.limbs[2], _shoulder, _elbow, ARM_RADIUS);
    setLimb(this.limbs[3], _elbow, _reach, ARM_RADIUS);

    // A fresh coconut swells into the hand while reloading; it is gone the moment it is thrown.
    const held =
      phase === "idle" || phase === "windup"
        ? 1
        : phase === "reload"
          ? Math.max(0, 1 - timer / (RELOAD_SECONDS * 0.5))
          : 0;
    this.coconut.visible = held > 0.01;
    this.coconut.position.copy(_reach);
    this.coconut.scale.setScalar(Math.min(1, held));
    this.handWorld.copy(_reach).add(this.root.position);
    return threw;
  }
}
