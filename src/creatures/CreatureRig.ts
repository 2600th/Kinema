import { type SpringState, stepSpring } from "@core/spring";
import { SquashStretch, volumePreservingScale } from "@juice/SquashStretch";
import { applyRimLight } from "@level/style/rimLight";
import { createToyMaterial, TOY_PALETTE } from "@level/style/toyStyle";
import * as THREE from "three";

export type CreatureSpecies = "critter" | "chomper";

export interface CreatureLook {
  species: CreatureSpecies;
  bodyColor: number;
  accentColor: number;
  /** Body sphere radius (m). Overall height is roughly 2x this. */
  radius: number;
}

const HOP_GRAVITY = 24;

// Shared unit geometries: every creature reuses them, scaled per part.
let sharedGeometry: {
  sphere: THREE.BufferGeometry;
  smallSphere: THREE.BufferGeometry;
  cone: THREE.BufferGeometry;
  brow: THREE.BufferGeometry;
  stalk: THREE.BufferGeometry;
} | null = null;
const sharedMaterials = new Map<number, THREE.MeshStandardMaterial>();
let alertTexture: THREE.CanvasTexture | null = null;

function geometry() {
  sharedGeometry ??= {
    sphere: new THREE.IcosahedronGeometry(1, 3),
    smallSphere: new THREE.IcosahedronGeometry(1, 2),
    cone: new THREE.ConeGeometry(1, 1, 12).translate(0, 0.5, 0),
    brow: new THREE.CapsuleGeometry(0.5, 1, 4, 8).rotateZ(Math.PI / 2),
    stalk: new THREE.CylinderGeometry(1, 1, 1, 8).translate(0, 0.5, 0),
  };
  return sharedGeometry;
}

function material(color: number, roughness = 0.34): THREE.MeshStandardMaterial {
  const key = color * 10 + Math.round(roughness * 9);
  let mat = sharedMaterials.get(key);
  if (!mat) {
    mat = createToyMaterial(color, { roughness });
    // Soft white rim: the glossy-vinyl sheen that lifts the toy bodies off the floor.
    applyRimLight(mat, { strength: 0.4, power: 3 });
    sharedMaterials.set(key, mat);
  }
  return mat;
}

function getAlertTexture(): THREE.CanvasTexture {
  if (alertTexture) return alertTexture;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 128;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    ctx.fillStyle = "#ffffff";
    ctx.beginPath();
    ctx.arc(64, 64, 56, 0, Math.PI * 2);
    ctx.fill();
    ctx.lineWidth = 8;
    ctx.strokeStyle = "#ff5a5f";
    ctx.stroke();
    ctx.fillStyle = "#ff5a5f";
    ctx.font = "bold 86px system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("!", 64, 70);
  }
  alertTexture = new THREE.CanvasTexture(canvas);
  alertTexture.colorSpace = THREE.SRGBColorSpace;
  return alertTexture;
}

/** Free the shared geometries, materials and textures (call when no creature remains). */
export function disposeCreatureAssets(): void {
  if (sharedGeometry) {
    for (const g of Object.values(sharedGeometry)) g.dispose();
    sharedGeometry = null;
  }
  for (const m of sharedMaterials.values()) m.dispose();
  sharedMaterials.clear();
  alertTexture?.dispose();
  alertTexture = null;
}

function part(geo: THREE.BufferGeometry, mat: THREE.Material, scale: THREE.Vector3Tuple, pos: THREE.Vector3Tuple) {
  const mesh = new THREE.Mesh(geo, mat);
  mesh.scale.set(...scale);
  mesh.position.set(...pos);
  mesh.castShadow = true;
  return mesh;
}

function easeOutBack(t: number): number {
  const c = 1.9;
  const x = t - 1;
  return 1 + (c + 1) * x * x * x + c * x * x;
}

/**
 * Procedural toy creature: a glossy body with blinking eyes that track a target, waddling
 * feet, hops, squash & stretch and an alert "!" pop. Built from a handful of shared primitives
 * and animated in code, so it costs no asset downloads and no skinning.
 */
export class CreatureRig {
  /** Placed at the creature's feet; rotation.y is its facing. */
  readonly root = new THREE.Group();
  readonly look: CreatureLook;
  private readonly bodyPivot = new THREE.Group();
  private readonly eyes: THREE.Group[] = [];
  private readonly pupils: THREE.Mesh[] = [];
  private readonly feet: THREE.Mesh[] = [];
  private readonly antennaTip: THREE.Object3D | null = null;
  private readonly alert: THREE.Sprite;
  private readonly squash = new SquashStretch();
  private readonly lookLocal = new THREE.Vector3();
  private stepPhase = 0;
  private time = Math.random() * 10;
  private hopY = 0;
  private hopVelocity = 0;
  private blinkTimer = 1 + Math.random() * 3;
  private blinkLeft = 0;
  private alertTime = -1;
  private alertDuration = 0;
  private flatten = 0;
  private flattened = false;
  private readonly antenna: SpringState = { value: 0, velocity: 0 };
  private lastSpeed = 0;

  constructor(look: CreatureLook) {
    this.look = look;
    const g = geometry();
    const r = look.radius;
    this.root.add(this.bodyPivot);

    const body = part(g.sphere, material(look.bodyColor, 0.3), [r, r * 0.92, r], [0, r * 0.98, 0]);
    this.bodyPivot.add(body);

    // Eyes: white ball + dark pupil, grouped so blinking scales the whole eye.
    const eyeR = r * (look.species === "chomper" ? 0.24 : 0.3);
    for (const side of [-1, 1]) {
      const eye = new THREE.Group();
      eye.position.set(side * r * 0.36, r * 1.22, r * 0.78);
      eye.add(part(g.smallSphere, material(TOY_PALETTE.white, 0.2), [eyeR, eyeR, eyeR * 0.8], [0, 0, 0]));
      const pupil = part(
        g.smallSphere,
        material(TOY_PALETTE.charcoal, 0.15),
        [eyeR * 0.5, eyeR * 0.56, eyeR * 0.4],
        [0, 0, eyeR * 0.62],
      );
      eye.add(pupil);
      this.bodyPivot.add(eye);
      this.eyes.push(eye);
      this.pupils.push(pupil);
    }

    const footMat = material(look.species === "chomper" ? TOY_PALETTE.charcoal : TOY_PALETTE.cream, 0.5);
    for (const side of [-1, 1]) {
      const foot = part(g.smallSphere, footMat, [r * 0.3, r * 0.18, r * 0.38], [side * r * 0.42, r * 0.14, 0]);
      this.root.add(foot);
      this.feet.push(foot);
    }

    if (look.species === "chomper") {
      // Wide grin, two fangs, angry brows and a crown of soft spikes.
      this.bodyPivot.add(
        part(g.smallSphere, material(0x5a1830, 0.4), [r * 0.5, r * 0.2, r * 0.22], [0, r * 0.66, r * 0.84]),
      );
      for (const side of [-1, 1]) {
        const fang = part(
          g.cone,
          material(TOY_PALETTE.white, 0.3),
          [r * 0.08, r * 0.16, r * 0.08],
          [side * r * 0.2, r * 0.78, r * 0.98],
        );
        fang.rotation.x = Math.PI;
        this.bodyPivot.add(fang);
        const brow = part(
          g.brow,
          material(TOY_PALETTE.charcoal, 0.5),
          [r * 0.12, r * 0.12, r * 0.12],
          [side * r * 0.34, r * 1.52, r * 0.86],
        );
        brow.scale.set(r * 0.22, r * 0.09, r * 0.09);
        brow.rotation.z = side * -0.42;
        this.bodyPivot.add(brow);
      }
      for (let i = 0; i < 3; i++) {
        const angle = (i - 1) * 0.55;
        const spike = part(
          g.cone,
          material(look.accentColor, 0.3),
          [r * 0.16, r * 0.4, r * 0.16],
          [Math.sin(angle) * r * 0.62, r * 1.6 + Math.cos(angle) * r * 0.1, -r * 0.1],
        );
        spike.rotation.z = -angle * 0.9;
        this.bodyPivot.add(spike);
      }
    } else {
      // Rosy cheeks and a springy antenna.
      for (const side of [-1, 1]) {
        this.bodyPivot.add(
          part(
            g.smallSphere,
            material(TOY_PALETTE.bubblegum, 0.6),
            [r * 0.13, r * 0.08, r * 0.04],
            [side * r * 0.62, r * 0.96, r * 0.72],
          ),
        );
      }
      const antenna = new THREE.Group();
      antenna.position.set(0, r * 1.82, 0);
      antenna.add(part(g.stalk, material(look.bodyColor, 0.3), [r * 0.05, r * 0.55, r * 0.05], [0, 0, 0]));
      antenna.add(
        part(g.smallSphere, material(look.accentColor, 0.25), [r * 0.15, r * 0.15, r * 0.15], [0, r * 0.6, 0]),
      );
      this.bodyPivot.add(antenna);
      this.antennaTip = antenna;
    }

    this.alert = new THREE.Sprite(
      new THREE.SpriteMaterial({ map: getAlertTexture(), depthTest: false, transparent: true }),
    );
    this.alert.renderOrder = 10;
    this.alert.visible = false;
    this.alert.position.set(0, r * 2.9, 0);
    this.root.add(this.alert);
  }

  /** Total height to the top of the head (used for stomp checks). */
  get height(): number {
    return this.look.radius * 1.9;
  }

  hop(speed = 3.2): void {
    if (this.hopY > 0.02 || this.flattened) return;
    this.hopVelocity = speed;
    this.squash.impulse(2.4);
  }

  showAlert(seconds = 0.9): void {
    this.alertTime = 0;
    this.alertDuration = seconds;
    this.alert.visible = true;
  }

  setFlattened(flattened: boolean): void {
    if (flattened && !this.flattened) this.squash.reset();
    if (!flattened && this.flattened) this.squash.impulse(4);
    this.flattened = flattened;
  }

  /**
   * Animate one render frame. `velX/velZ` is the creature's ground velocity; `lookTarget` is a
   * world point the eyes (and, when `faceTarget`, the body) turn toward.
   */
  update(dt: number, velX: number, velZ: number, lookTarget: THREE.Vector3 | null, faceTarget = false): void {
    this.time += dt;
    const r = this.look.radius;
    const speed = Math.hypot(velX, velZ);

    // Facing: toward the target when asked, otherwise along the direction of travel.
    let desiredYaw: number | null = null;
    if (faceTarget && lookTarget) {
      desiredYaw = Math.atan2(lookTarget.x - this.root.position.x, lookTarget.z - this.root.position.z);
    } else if (speed > 0.08) {
      desiredYaw = Math.atan2(velX, velZ);
    }
    if (desiredYaw !== null) {
      const diff = ((desiredYaw - this.root.rotation.y + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
      this.root.rotation.y += diff * (1 - Math.exp(-10 * dt));
    }

    // Waddle: feet alternate, body bobs and leans into the run.
    const moving = Math.min(1, speed / 1.5);
    this.stepPhase += dt * speed * (3.2 / Math.max(0.2, r));
    for (let i = 0; i < this.feet.length; i++) {
      const phase = this.stepPhase + i * Math.PI;
      const foot = this.feet[i];
      foot.position.z = Math.sin(phase) * r * 0.32 * moving;
      foot.position.y = r * 0.14 + Math.max(0, Math.cos(phase)) * r * 0.26 * moving;
    }
    const bob = Math.abs(Math.sin(this.stepPhase)) * r * 0.1 * moving;
    this.bodyPivot.rotation.x = THREE.MathUtils.damp(this.bodyPivot.rotation.x, Math.min(0.28, speed * 0.07), 8, dt);

    // Hop arc.
    if (this.hopY > 0 || this.hopVelocity > 0) {
      this.hopVelocity -= HOP_GRAVITY * dt;
      this.hopY += this.hopVelocity * dt;
      if (this.hopY <= 0) {
        this.hopY = 0;
        this.hopVelocity = 0;
        this.squash.impulse(-3);
      }
    }
    this.bodyPivot.position.y = bob + this.hopY;
    for (const foot of this.feet) foot.position.y += this.hopY;

    // Squash & stretch, plus a slow idle breath; stomped creatures go pancake-flat.
    this.squash.setTarget(this.flattened ? 0 : (1 - moving) * Math.sin(this.time * 2.2) * 0.035);
    this.flatten = THREE.MathUtils.damp(this.flatten, this.flattened ? 1 : 0, 16, dt);
    const { xz, y } = volumePreservingScale(this.squash.update(dt));
    const flatY = 1 - 0.8 * this.flatten;
    const flatXZ = 1 + 0.45 * this.flatten;
    this.bodyPivot.scale.set(xz * flatXZ, y * flatY, xz * flatXZ);

    // Eyes: blink now and then; pupils slide toward the look target.
    this.blinkTimer -= dt;
    if (this.blinkTimer <= 0) {
      this.blinkLeft = 0.12;
      this.blinkTimer = 1.8 + Math.random() * 3.5;
    }
    this.blinkLeft = Math.max(0, this.blinkLeft - dt);
    const eyeOpen = this.flattened ? 0.15 : this.blinkLeft > 0 ? 0.12 : 1;
    let lookX = 0;
    let lookY = 0;
    if (lookTarget) {
      this.lookLocal.copy(lookTarget);
      this.root.worldToLocal(this.lookLocal);
      const len = Math.hypot(this.lookLocal.x, this.lookLocal.y - r * 1.2, this.lookLocal.z) || 1;
      lookX = THREE.MathUtils.clamp(this.lookLocal.x / len, -1, 1);
      lookY = THREE.MathUtils.clamp((this.lookLocal.y - r * 1.2) / len, -1, 1);
    }
    for (let i = 0; i < this.eyes.length; i++) {
      this.eyes[i].scale.y = THREE.MathUtils.damp(this.eyes[i].scale.y, eyeOpen, 30, dt);
      const pupil = this.pupils[i];
      const eyeR = pupil.scale.x * 2;
      pupil.position.x = THREE.MathUtils.damp(pupil.position.x, lookX * eyeR * 0.4, 12, dt);
      pupil.position.y = THREE.MathUtils.damp(pupil.position.y, lookY * eyeR * 0.35, 12, dt);
    }

    // Antenna: a damped spring driven by changes in speed.
    if (this.antennaTip) {
      const accel = (speed - this.lastSpeed) / Math.max(dt, 1e-3);
      stepSpring(this.antenna, 60, 6, dt, -accel * 0.08);
      this.antennaTip.rotation.x = THREE.MathUtils.clamp(this.antenna.value, -0.7, 0.7);
    }
    this.lastSpeed = speed;

    // Alert "!" pops in with overshoot, then shrinks away.
    if (this.alertTime >= 0) {
      this.alertTime += dt;
      const t = this.alertTime;
      const out = this.alertDuration - 0.15;
      const scale = t < 0.22 ? easeOutBack(t / 0.22) : t > out ? Math.max(0, 1 - (t - out) / 0.15) : 1;
      this.alert.scale.setScalar(scale * r * 1.3);
      if (t >= this.alertDuration) {
        this.alertTime = -1;
        this.alert.visible = false;
      }
    }
  }

  dispose(): void {
    this.root.removeFromParent();
    this.alert.material.dispose();
  }
}
