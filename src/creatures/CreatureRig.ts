import { type SpringState, stepSpring } from "@core/spring";
import { easeOutBack } from "@juice/easing";
import { SquashStretch, volumePreservingScale } from "@juice/SquashStretch";
import { applyRimLight } from "@level/style/rimLight";
import { createToyMaterial, TOY_PALETTE } from "@level/style/toyStyle";
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

export type CreatureSpecies = "critter" | "chomper";

/** Body sphere radius of each species (m). */
export const CREATURE_RADIUS: Readonly<Record<CreatureSpecies, number>> = { critter: 0.32, chomper: 0.5 };

export interface CreatureLook {
  species: CreatureSpecies;
  bodyColor: number;
  accentColor: number;
  /** Body sphere radius (m). Overall height is roughly 2x this. */
  radius: number;
}

const HOP_GRAVITY = 24;

// Shared unit geometries: every creature reuses them, scaled per part.
type SharedGeometry = Record<
  | "smallSphere"
  | "cone"
  | "brow"
  | "pear"
  | "smile"
  | "upperJaw"
  | "lowerJaw"
  | "mouthRoof"
  | "mouthFloor"
  | "upperTeeth"
  | "lowerTeeth"
  | "spikes",
  THREE.BufferGeometry
>;
let sharedGeometry: SharedGeometry | null = null;
const sharedMaterials = new Map<number, THREE.MeshStandardMaterial>();
let alertTexture: THREE.CanvasTexture | null = null;

/** Teeth around the front of a jaw rim (unit radius), pointing down (-1) or up (+1). */
function createTeeth(count: number, direction: 1 | -1, height: number): THREE.BufferGeometry {
  const teeth: THREE.BufferGeometry[] = [];
  const spread = 1.15;
  for (let i = 0; i < count; i++) {
    const angle = count === 1 ? 0 : -spread + (i / (count - 1)) * spread * 2;
    const tooth = new THREE.ConeGeometry(0.09, height, 8);
    if (direction < 0) tooth.rotateX(Math.PI);
    tooth.translate(Math.sin(angle) * 0.88, (direction * height) / 2, Math.cos(angle) * 0.88);
    teeth.push(tooth);
  }
  return mergeGeometries(teeth, false);
}

/** A crest of three soft spikes over the top of a unit head. */
function createSpikes(): THREE.BufferGeometry {
  const spikes: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 3; i++) {
    const lean = (i - 1) * 0.5;
    const spike = new THREE.ConeGeometry(0.17, i === 1 ? 0.5 : 0.4, 12).translate(0, 0.2, 0);
    spike.rotateX(-lean).translate(0, Math.cos(lean) * 0.9, -Math.sin(lean) * 0.9 - 0.05);
    spikes.push(spike);
  }
  return mergeGeometries(spikes, false);
}

function geometry(): SharedGeometry {
  if (sharedGeometry) return sharedGeometry;
  // Pear silhouette for the friendly critter: a full belly narrowing to the head.
  const pear = new THREE.SplineCurve(
    [
      [0, -0.98],
      [0.55, -0.93],
      [0.9, -0.62],
      [1, -0.2],
      [0.9, 0.28],
      [0.7, 0.66],
      [0.4, 0.93],
      [0, 1],
    ].map(([x, y]) => new THREE.Vector2(x, y)),
  ).getPoints(26);
  for (const point of pear) point.x = Math.max(0, point.x);
  sharedGeometry = {
    smallSphere: new THREE.IcosahedronGeometry(1, 2),
    cone: new THREE.ConeGeometry(1, 1, 12).translate(0, 0.5, 0),
    brow: new THREE.CapsuleGeometry(0.5, 1, 4, 8).rotateZ(Math.PI / 2),
    pear: new THREE.LatheGeometry(pear, 28),
    smile: new THREE.TorusGeometry(0.13, 0.032, 6, 14, Math.PI).rotateZ(Math.PI),
    // The chomper's head is two half shells hinged at the back.
    upperJaw: new THREE.SphereGeometry(1, 28, 12, 0, Math.PI * 2, 0, Math.PI / 2),
    lowerJaw: new THREE.SphereGeometry(1, 28, 12, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2),
    mouthRoof: new THREE.CircleGeometry(0.98, 28).rotateX(Math.PI / 2),
    mouthFloor: new THREE.CircleGeometry(0.98, 28).rotateX(-Math.PI / 2),
    upperTeeth: createTeeth(7, -1, 0.24),
    lowerTeeth: createTeeth(6, 1, 0.19),
    spikes: createSpikes(),
  };
  return sharedGeometry;
}

/** A paler tint of a body colour, for bellies. */
function lighten(color: number, amount = 0.55): number {
  return new THREE.Color(color).lerp(new THREE.Color(0xffffff), amount).getHex();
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
  private readonly ears: THREE.Object3D[] = [];
  private readonly arms: THREE.Object3D[] = [];
  private tail: THREE.Object3D | null = null;
  private upperJaw: THREE.Object3D | null = null;
  private lowerJaw: THREE.Object3D | null = null;
  private jawOpen = 0;
  private aggro = false;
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

    // Everything on the body is laid out on a unit head and scaled to the creature's radius.
    const head = new THREE.Group();
    head.position.set(0, r * 0.98, 0);
    head.scale.set(r, r * 0.92, r);
    this.bodyPivot.add(head);
    const bodyMat = material(look.bodyColor, 0.3);
    const chomper = look.species === "chomper";
    /** What the eyes and brows ride on: the chomper's lift with its upper jaw. */
    let face: THREE.Object3D = head;

    if (chomper) {
      // Hinged jaws: dark mouth, tongue and two rows of teeth. The hinge sits at the back.
      const hinge: THREE.Vector3Tuple = [0, 0.04, -0.82];
      const unhinge: THREE.Vector3Tuple = [0, -0.04, 0.82];
      const mouthMat = material(0x4a1228, 0.6);
      const toothMat = material(TOY_PALETTE.white, 0.3);
      const upper = new THREE.Group();
      upper.position.set(...hinge);
      const upperParts = new THREE.Group();
      upperParts.position.set(...unhinge);
      upperParts.add(
        part(g.upperJaw, bodyMat, [1, 1, 1], [0, 0, 0]),
        part(g.mouthRoof, mouthMat, [1, 1, 1], [0, 0.01, 0]),
        part(g.upperTeeth, toothMat, [1, 1, 1], [0, 0, 0]),
        part(g.spikes, material(look.accentColor, 0.3), [1, 1, 1], [0, 0, 0]),
      );
      upper.add(upperParts);
      const lower = new THREE.Group();
      lower.position.set(...hinge);
      const lowerParts = new THREE.Group();
      lowerParts.position.set(...unhinge);
      lowerParts.add(
        part(g.lowerJaw, bodyMat, [1, 1, 1], [0, 0, 0]),
        part(g.mouthFloor, mouthMat, [1, 1, 1], [0, -0.01, 0]),
        part(g.lowerTeeth, toothMat, [1, 1, 1], [0, 0, 0]),
        part(g.smallSphere, material(TOY_PALETTE.bubblegum, 0.45), [0.42, 0.1, 0.5], [0, 0.02, 0.22]),
      );
      lower.add(lowerParts);
      head.add(lower, upper);
      this.upperJaw = upper;
      this.lowerJaw = lower;
      face = upperParts;
      for (const side of [-1, 1]) {
        const brow = part(g.brow, material(TOY_PALETTE.charcoal, 0.5), [0.22, 0.09, 0.09], [side * 0.36, 0.76, 0.58]);
        brow.rotation.z = side * 0.42;
        upperParts.add(brow);
      }
    } else {
      // Pear body with a pale belly, a smile, rosy cheeks, floppy ears, flippers and a tail.
      head.add(part(g.pear, bodyMat, [1, 1, 1], [0, 0, 0]));
      head.add(part(g.smallSphere, material(lighten(look.bodyColor), 0.4), [0.62, 0.58, 0.3], [0, -0.3, 0.7]));
      head.add(part(g.smile, material(TOY_PALETTE.charcoal, 0.5), [1, 1, 1], [0, 0.02, 0.93]));
      for (const side of [-1, 1]) {
        head.add(
          part(g.smallSphere, material(TOY_PALETTE.bubblegum, 0.6), [0.13, 0.08, 0.04], [side * 0.56, 0.02, 0.78]),
        );
        const ear = new THREE.Group();
        ear.position.set(side * 0.4, 0.74, -0.04);
        ear.rotation.z = side * -0.55;
        ear.add(part(g.smallSphere, bodyMat, [0.17, 0.4, 0.1], [0, 0.34, 0]));
        ear.add(part(g.smallSphere, material(look.accentColor, 0.35), [0.1, 0.27, 0.06], [0, 0.34, 0.06]));
        head.add(ear);
        this.ears.push(ear);
        const arm = new THREE.Group();
        arm.position.set(side * 0.88, -0.08, 0.12);
        arm.add(part(g.smallSphere, bodyMat, [0.14, 0.3, 0.16], [0, -0.24, 0]));
        head.add(arm);
        this.arms.push(arm);
      }
      this.tail = part(g.smallSphere, material(look.accentColor, 0.3), [0.17, 0.17, 0.17], [0, -0.5, -0.92]);
      head.add(this.tail);
    }

    // Eyes: white ball, dark pupil and a glint, grouped so blinking scales the whole eye.
    const eyeR = chomper ? 0.24 : 0.3;
    const eyeSpot: THREE.Vector3Tuple = chomper ? [0.37, 0.56, 0.66] : [0.32, 0.36, 0.7];
    for (const side of [-1, 1]) {
      const eye = new THREE.Group();
      eye.position.set(side * eyeSpot[0], eyeSpot[1], eyeSpot[2]);
      eye.add(part(g.smallSphere, material(TOY_PALETTE.white, 0.2), [eyeR, eyeR, eyeR * 0.8], [0, 0, 0]));
      const pupil = part(
        g.smallSphere,
        material(TOY_PALETTE.charcoal, 0.15),
        [eyeR * 0.5, eyeR * 0.56, eyeR * 0.4],
        [0, 0, eyeR * 0.62],
      );
      // The glint is a child of the pupil (sized against its scale) so it follows the gaze.
      const glint = part(g.smallSphere, material(TOY_PALETTE.white, 0.2), [0.32, 0.3, 0.3], [0.38, 0.42, 0.78]);
      glint.castShadow = false;
      pupil.add(glint);
      eye.add(pupil);
      face.add(eye);
      this.eyes.push(eye);
      this.pupils.push(pupil);
    }

    const footMat = material(chomper ? TOY_PALETTE.charcoal : TOY_PALETTE.cream, 0.5);
    for (const side of [-1, 1]) {
      const foot = part(g.smallSphere, footMat, [r * 0.3, r * 0.18, r * 0.38], [side * r * 0.42, r * 0.14, 0]);
      this.root.add(foot);
      this.feet.push(foot);
    }

    // The "!" texture is drawn the first time a creature is alerted.
    this.alert = new THREE.Sprite(new THREE.SpriteMaterial({ depthTest: false, transparent: true }));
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
    if (!this.alert.material.map) {
      this.alert.material.map = getAlertTexture();
      this.alert.material.needsUpdate = true;
    }
    this.alert.visible = true;
  }

  /** Chompers snap their jaws while aggravated (spotting or chasing the hero). */
  setAggro(aggro: boolean): void {
    this.aggro = aggro;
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

    // Ears and tail: a damped spring kicked by changes in speed and by hops.
    const accel = (speed - this.lastSpeed) / Math.max(dt, 1e-3);
    stepSpring(this.antenna, 60, 6, dt, -accel * 0.08 - this.hopVelocity * 0.6);
    const flop = THREE.MathUtils.clamp(this.antenna.value, -0.7, 0.7);
    for (const ear of this.ears) ear.rotation.x = flop - 0.12;
    if (this.tail) this.tail.position.x = Math.sin(this.time * (lookTarget ? 11 : 3)) * (lookTarget ? 0.12 : 0.04);
    // Flippers: flap with each step and fling up through a hop.
    for (let i = 0; i < this.arms.length; i++) {
      const side = i === 0 ? -1 : 1;
      const swing = Math.sin(this.stepPhase + i * Math.PI) * 0.5 * moving;
      const lift = THREE.MathUtils.clamp(this.hopY / Math.max(r, 0.1), 0, 1) * 1.5;
      this.arms[i].rotation.z = side * (0.35 + lift) + flop * 0.3 * side;
      this.arms[i].rotation.x = swing;
    }

    // Jaws: a lazy breath when calm, a wide gape on the alert, fast snapping on the chase.
    if (this.upperJaw && this.lowerJaw) {
      let open = 0.07 + Math.sin(this.time * 2.2) * 0.03;
      if (this.flattened) open = 0;
      else if (this.alertTime >= 0) open = 0.75;
      else if (this.aggro) open = 0.18 + Math.max(0, Math.sin(this.time * 15)) * 0.5;
      this.jawOpen = THREE.MathUtils.damp(this.jawOpen, open, 26, dt);
      this.upperJaw.rotation.x = -this.jawOpen;
      this.lowerJaw.rotation.x = this.jawOpen * 0.3;
    }
    this.lastSpeed = speed;

    // Alert "!" pops in with overshoot, then shrinks away.
    if (this.alertTime >= 0) {
      this.alertTime += dt;
      const t = this.alertTime;
      const out = this.alertDuration - 0.15;
      const scale = t < 0.22 ? easeOutBack(t / 0.22, 1.9) : t > out ? Math.max(0, 1 - (t - out) / 0.15) : 1;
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
