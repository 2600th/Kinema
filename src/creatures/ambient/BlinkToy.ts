import { paint, paintByFace, paintedMesh } from "@level/style/paint";
import { createPlinthGeometry } from "@level/style/sandboxKit";
import { createStarGeometry } from "@level/style/starGeometry";
import { TOY_PALETTE } from "@level/style/toyStyle";
import * as THREE from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";

/**
 * A toy that is never the same twice: every time it is out of the camera's sight it becomes
 * something else, and it holds perfectly still while watched. A small nod to puzzle games where
 * the world rearranges itself behind your back.
 */

/** The toy must be out of view this long before it changes, so a flick of the camera is not enough. */
export const BLINK_UNSEEN_SECONDS = 0.35;
const TOY_HEIGHT = 1.1;

export interface BlinkState {
  /** Which toy is on the plinth. */
  index: number;
  unseen: number;
  /** Already changed during this spell out of view. */
  changed: boolean;
}

export function createBlinkState(): BlinkState {
  return { index: 0, unseen: 0, changed: false };
}

/** Advance the toy: it changes once per spell out of sight. Returns true when it changes. */
export function stepBlink(state: BlinkState, inView: boolean, dt: number, toyCount: number): boolean {
  if (inView) {
    state.unseen = 0;
    state.changed = false;
    return false;
  }
  state.unseen += dt;
  if (state.changed || state.unseen < BLINK_UNSEEN_SECONDS) return false;
  state.changed = true;
  state.index = (state.index + 1) % toyCount;
  return true;
}

function createToys(): THREE.Mesh[] {
  const stripes = (geometry: THREE.BufferGeometry, a: number, b: number, bands: number) =>
    paintByFace(geometry, (center) => (Math.floor((center.y + 10) * bands) % 2 ? a : b));
  return [
    paintedMesh(
      [
        paint(new RoundedBoxGeometry(0.8, 0.8, 0.8, 4, 0.1), TOY_PALETTE.sky),
        paint(createStarGeometry(0.22, 0.04).translate(0, 0, 0.41), TOY_PALETTE.sunny),
      ],
      "BlinkCube",
    ),
    paintedMesh(
      [stripes(new THREE.SphereGeometry(0.46, 28, 20), TOY_PALETTE.coral, TOY_PALETTE.white, 4)],
      "BlinkBall",
    ),
    paintedMesh([paint(createStarGeometry(0.52, 0.24), TOY_PALETTE.sunny)], "BlinkStar"),
    paintedMesh(
      [
        stripes(new THREE.ConeGeometry(0.4, 0.9, 24, 8), TOY_PALETTE.grape, TOY_PALETTE.lemon, 5),
        paint(new THREE.SphereGeometry(0.09, 12, 8).translate(0, 0.5, 0), TOY_PALETTE.white),
      ],
      "BlinkHat",
    ),
    paintedMesh([paint(new THREE.TorusGeometry(0.36, 0.15, 16, 40), TOY_PALETTE.mint)], "BlinkRing"),
    paintedMesh(
      [
        paint(new THREE.SphereGeometry(0.34, 20, 14).scale(1.15, 0.9, 1), TOY_PALETTE.lemon),
        paint(new THREE.SphereGeometry(0.22, 18, 12).translate(0.26, 0.34, 0), TOY_PALETTE.lemon),
        paint(
          new THREE.ConeGeometry(0.07, 0.16, 8).rotateZ(-Math.PI / 2).translate(0.5, 0.32, 0),
          TOY_PALETTE.tangerine,
        ),
        paint(new THREE.SphereGeometry(0.03, 8, 6).translate(0.36, 0.42, 0.16), TOY_PALETTE.charcoal),
        paint(new THREE.SphereGeometry(0.03, 8, 6).translate(0.36, 0.42, -0.16), TOY_PALETTE.charcoal),
      ],
      "BlinkDuck",
    ),
  ];
}

const _frustum = new THREE.Frustum();
const _matrix = new THREE.Matrix4();
const _sphere = new THREE.Sphere(new THREE.Vector3(), 0.75);

export class BlinkToy {
  readonly root = new THREE.Group();
  readonly state = createBlinkState();
  private readonly toys = createToys();

  constructor(index: number) {
    this.root.name = `Ambient_BlinkToy${index}`;
    this.root.add(paintedMesh(createPlinthGeometry(0.62, 0.5, TOY_PALETTE.grape), "BlinkPlinth"));
    this.toys.forEach((toy, i) => {
      toy.position.y = TOY_HEIGHT;
      toy.visible = i === 0;
      this.root.add(toy);
    });
  }

  /** Whether the toy is inside the camera's view (it does not account for things in the way). */
  inView(camera: THREE.Camera): boolean {
    _frustum.setFromProjectionMatrix(_matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    _sphere.center.copy(this.root.position);
    _sphere.center.y += TOY_HEIGHT;
    return _frustum.intersectsSphere(_sphere);
  }

  update(dt: number, camera: THREE.Camera): void {
    if (!stepBlink(this.state, this.inView(camera), dt, this.toys.length)) return;
    this.toys.forEach((toy, i) => {
      toy.visible = i === this.state.index;
    });
    // It also turns to a new angle, so even the plinth's guest list feels unreliable.
    this.toys[this.state.index].rotation.y = this.state.index * 1.3;
  }
}
