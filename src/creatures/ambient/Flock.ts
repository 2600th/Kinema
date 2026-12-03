import { TOY_PALETTE } from "@level/style/toyStyle";
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

/**
 * A handful of little birds pecking about on the ground. Run at them and they burst into the
 * air, wheel overhead while the hero is close, and glide back to their spots once it is quiet.
 */

/** The hero inside this range startles a flock; it settles once they are beyond the calm range. */
export const FLOCK_STARTLE_RANGE = 4.2;
export const FLOCK_CALM_RANGE = 7.5;
const CALM_SECONDS = 2.2;
const BIRD_COLORS = [TOY_PALETTE.white, TOY_PALETTE.sky, TOY_PALETTE.lemon, TOY_PALETTE.bubblegum, TOY_PALETTE.mint];
const WING_OUT = 0.07;

interface Bird {
  readonly perch: THREE.Vector3;
  readonly position: THREE.Vector3;
  readonly velocity: THREE.Vector3;
  flying: boolean;
  yaw: number;
  readonly phase: number;
  readonly orbitRadius: number;
  readonly orbitHeight: number;
}

/** Bodies point along +Z; a wing's hinge is on its inner edge. */
export function createBirdGeometries(): { body: THREE.BufferGeometry; wing: THREE.BufferGeometry } {
  const flat = (geometry: THREE.BufferGeometry) => (geometry.index ? geometry.toNonIndexed() : geometry);
  const body = mergeGeometries([
    flat(new THREE.SphereGeometry(0.1, 12, 8).scale(0.85, 0.85, 1.35)),
    flat(new THREE.SphereGeometry(0.075, 10, 8).translate(0, 0.07, 0.12)),
    flat(new THREE.ConeGeometry(0.03, 0.08, 6).rotateX(Math.PI / 2).translate(0, 0.06, 0.22)),
    flat(
      new THREE.ConeGeometry(0.06, 0.16, 4)
        .rotateX(-Math.PI / 2)
        .scale(1, 0.3, 1)
        .translate(0, 0.02, -0.18),
    ),
  ]);
  const wing = new THREE.PlaneGeometry(0.2, 0.13).rotateX(-Math.PI / 2).translate(0.1, 0, 0);
  return { body, wing };
}

const _toTarget = new THREE.Vector3();
const _target = new THREE.Vector3();
const _body = new THREE.Object3D();
const _wing = new THREE.Matrix4();
const _hinge = new THREE.Matrix4();
const _turn = new THREE.Matrix4();
_body.rotation.order = "YXZ";

export class Flock {
  readonly birds: Bird[] = [];
  startled = false;
  private calm = 0;

  /** `center` is on the ground; `random` scatters the perches around it. */
  constructor(
    readonly center: THREE.Vector3,
    count: number,
    random: () => number,
  ) {
    for (let i = 0; i < count; i++) {
      const angle = random() * Math.PI * 2;
      const reach = 0.35 + random() * 1.1;
      const perch = new THREE.Vector3(center.x + Math.cos(angle) * reach, center.y, center.z + Math.sin(angle) * reach);
      this.birds.push({
        perch,
        position: perch.clone(),
        velocity: new THREE.Vector3(),
        flying: false,
        yaw: random() * Math.PI * 2,
        phase: random() * Math.PI * 2,
        orbitRadius: 1.8 + random() * 1.6,
        orbitHeight: 2.8 + random() * 1.6,
      });
    }
  }

  get count(): number {
    return this.birds.length;
  }

  update(dt: number, time: number, hero: THREE.Vector3): void {
    const distance = Math.hypot(hero.x - this.center.x, hero.z - this.center.z);
    if (distance < FLOCK_STARTLE_RANGE && Math.abs(hero.y - this.center.y) < 4) {
      this.startled = true;
      this.calm = 0;
    } else if (this.startled && distance > FLOCK_CALM_RANGE) {
      this.calm += dt;
      if (this.calm > CALM_SECONDS) this.startled = false;
    }

    for (const bird of this.birds) {
      if (this.startled && !bird.flying) {
        bird.flying = true;
        // Up and away from the hero, each a little differently.
        _toTarget.subVectors(bird.perch, hero).setY(0).normalize();
        bird.velocity.set(_toTarget.x * 3, 4.5 + Math.sin(bird.phase) * 1.2, _toTarget.z * 3);
      }
      if (!bird.flying) continue;

      if (this.startled) {
        const around = time * 1.1 + bird.phase;
        _target.set(
          this.center.x + Math.cos(around) * bird.orbitRadius,
          this.center.y + bird.orbitHeight + Math.sin(around * 1.7) * 0.4,
          this.center.z + Math.sin(around) * bird.orbitRadius,
        );
      } else {
        _target.copy(bird.perch);
      }
      _toTarget.subVectors(_target, bird.position);
      const gap = _toTarget.length();
      if (!this.startled && gap < 0.12) {
        bird.flying = false;
        bird.position.copy(bird.perch);
        bird.velocity.set(0, 0, 0);
        continue;
      }
      // Steer toward the target at a speed that eases off on the way in to land.
      _toTarget.multiplyScalar(Math.min(6.5, gap * 2.4 + 0.8) / Math.max(gap, 1e-4));
      bird.velocity.lerp(_toTarget, 1 - Math.exp(-3.2 * dt));
      bird.position.addScaledVector(bird.velocity, dt);
      bird.position.y = Math.max(bird.position.y, this.center.y);
      if (bird.velocity.x * bird.velocity.x + bird.velocity.z * bird.velocity.z > 0.05) {
        bird.yaw = Math.atan2(bird.velocity.x, bird.velocity.z);
      }
    }
  }

  /** Write this flock's birds into the shared instance buffers, starting at `offset`. */
  write(
    time: number,
    bodies: THREE.InstancedMesh,
    leftWings: THREE.InstancedMesh,
    rightWings: THREE.InstancedMesh,
    offset: number,
  ): void {
    this.birds.forEach((bird, i) => {
      let lift = 0;
      let pitch = 0;
      let flap: number;
      if (bird.flying) {
        pitch = THREE.MathUtils.clamp(-bird.velocity.y * 0.12, -0.6, 0.6);
        flap = Math.sin(time * 19 + bird.phase) * 0.95;
      } else {
        // On the ground: a hop now and then, and a peck in between.
        const beat = (time * 0.9 + bird.phase) % 3;
        lift = beat < 0.3 ? Math.sin((beat / 0.3) * Math.PI) * 0.07 : 0;
        pitch = beat > 1.4 && beat < 1.9 ? Math.sin(((beat - 1.4) / 0.5) * Math.PI) * 0.7 : 0;
        flap = -1.25;
      }
      _body.position.set(bird.position.x, bird.position.y + 0.1 + lift, bird.position.z);
      _body.rotation.set(pitch, bird.yaw, 0);
      _body.updateMatrix();
      bodies.setMatrixAt(offset + i, _body.matrix);
      // Each wing hangs off the body: out to its side, then swung about the hinge.
      for (const side of [1, -1]) {
        _hinge.makeTranslation(side * WING_OUT, 0.04, 0);
        _turn.makeRotationZ(side * flap);
        _wing.multiplyMatrices(_body.matrix, _hinge).multiply(_turn);
        if (side < 0) _wing.scale(_mirror);
        (side > 0 ? rightWings : leftWings).setMatrixAt(offset + i, _wing);
      }
    });
  }

  /** The colour of the bird at `index`. */
  static colorOf(index: number): number {
    return BIRD_COLORS[index % BIRD_COLORS.length];
  }
}

const _mirror = new THREE.Vector3(-1, 1, 1);
