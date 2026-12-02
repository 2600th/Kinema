import { STATE, type StateId } from "@core/types";
import * as THREE from "three";

/** What the face is showing. The screen draws each with eye and mouth shapes, never text. */
export type RobotMood = "neutral" | "happy" | "wide" | "squint" | "effort" | "hurt";

interface FacePose {
  /** Tall pill eyes, or arcs (smiling when upright, squeezed shut when turned on their side). */
  eyeShape: "pill" | "arc";
  eyeScaleX: number;
  eyeScaleY: number;
  /** Pill lean in radians; positive leans the tops together (determined). */
  eyeTilt: number;
  /** Arc turn in radians; a quarter turn points the closed side at the nose. */
  arcTurn: number;
  mouth: "smile" | "oh";
  mouthScaleX: number;
  mouthScaleY: number;
}

const POSES: Record<RobotMood, FacePose> = {
  neutral: {
    eyeShape: "pill",
    eyeScaleX: 1,
    eyeScaleY: 1,
    eyeTilt: 0,
    arcTurn: 0,
    mouth: "smile",
    mouthScaleX: 1,
    mouthScaleY: 1,
  },
  happy: {
    eyeShape: "arc",
    eyeScaleX: 1.2,
    eyeScaleY: 1.2,
    eyeTilt: 0,
    arcTurn: 0,
    mouth: "smile",
    mouthScaleX: 1.5,
    mouthScaleY: 1.6,
  },
  wide: {
    eyeShape: "pill",
    eyeScaleX: 1.22,
    eyeScaleY: 1.18,
    eyeTilt: 0,
    arcTurn: 0,
    mouth: "oh",
    mouthScaleX: 1,
    mouthScaleY: 1,
  },
  squint: {
    eyeShape: "pill",
    eyeScaleX: 1.2,
    eyeScaleY: 0.42,
    eyeTilt: 0,
    arcTurn: 0,
    mouth: "smile",
    mouthScaleX: 0.8,
    mouthScaleY: 0.5,
  },
  effort: {
    eyeShape: "pill",
    eyeScaleX: 1.05,
    eyeScaleY: 0.72,
    eyeTilt: 0.34,
    arcTurn: 0,
    mouth: "smile",
    mouthScaleX: 0.75,
    mouthScaleY: 0.25,
  },
  hurt: {
    eyeShape: "arc",
    eyeScaleX: 1.15,
    eyeScaleY: 1.15,
    eyeTilt: 0,
    arcTurn: Math.PI / 2,
    mouth: "oh",
    mouthScaleX: 1.3,
    mouthScaleY: 0.85,
  },
};

/** Falling faster than this (m/s) widens the eyes. */
const WIDE_EYED_FALL_SPEED = 7;

/** The mood the hero wears for what it is doing, before any momentary reaction. */
export function baseMoodFor(state: StateId, fallSpeed: number, sprinting: boolean): RobotMood {
  if (state === STATE.grab || state === STATE.climb) return "effort";
  if (state === STATE.rope || state === STATE.airJump) return "happy";
  if ((state === STATE.air || state === STATE.jump) && fallSpeed > WIDE_EYED_FALL_SPEED) return "wide";
  if (state === STATE.move && sprinting) return "effort";
  return "neutral";
}

const BLINK_DURATION = 0.14;
const BLINK_MIN_GAP = 1.6;
const BLINK_MAX_GAP = 4.6;
/** Chance that a blink is followed straight away by a second one. */
const DOUBLE_BLINK_CHANCE = 0.2;

/**
 * Which mood shows when: a base mood that follows what the hero is doing, short flashes that
 * override it (a coin, a landing, a hit), and a blink clock. No rendering, so it is unit-tested.
 */
export class MoodTimeline {
  private base: RobotMood = "neutral";
  private flashMood: RobotMood | null = null;
  private flashRemaining = 0;
  private blinkIn: number;
  private blinkRemaining = 0;

  constructor(private readonly random: () => number = Math.random) {
    this.blinkIn = this.nextBlinkGap();
  }

  get current(): RobotMood {
    return this.flashMood ?? this.base;
  }

  /** Eye openness from blinking alone: 1 open, 0 shut. */
  get blinkOpen(): number {
    if (this.blinkRemaining <= 0) return 1;
    const phase = 1 - this.blinkRemaining / BLINK_DURATION;
    return Math.abs(phase * 2 - 1);
  }

  setBase(mood: RobotMood): void {
    this.base = mood;
  }

  /** Show `mood` for `seconds`, over whatever the base mood is. A newer flash replaces an older one. */
  flash(mood: RobotMood, seconds: number): void {
    this.flashMood = mood;
    this.flashRemaining = seconds;
  }

  step(dt: number): void {
    if (this.flashMood) {
      this.flashRemaining -= dt;
      if (this.flashRemaining <= 0) this.flashMood = null;
    }
    if (this.blinkRemaining > 0) {
      this.blinkRemaining -= dt;
      return;
    }
    this.blinkIn -= dt;
    if (this.blinkIn <= 0) {
      this.blinkRemaining = BLINK_DURATION;
      this.blinkIn = this.random() < DOUBLE_BLINK_CHANCE ? 0.08 : this.nextBlinkGap();
    }
  }

  private nextBlinkGap(): number {
    return BLINK_MIN_GAP + this.random() * (BLINK_MAX_GAP - BLINK_MIN_GAP);
  }
}

interface Eye {
  pivot: THREE.Group;
  pill: THREE.Mesh;
  arc: THREE.Mesh;
  /** +1 for the eye on the model's left (+X), -1 for the right. */
  side: number;
}

/** Half-width of the screen the face below is laid out for; other screens scale it. */
const REFERENCE_SCREEN_HALF_WIDTH = 0.215;
const EYE_OFFSET_X = 0.088;
const EYE_OFFSET_Y = 0.014;
const MOUTH_OFFSET_Y = -0.072;
const GLOW_COLOR = 0x86ffd4;
/** How fast eye and mouth shapes ease to a new pose (per second). */
const POSE_RATE = 26;

/** Glowing eyes and mouth on the hero's face screen. */
export class RobotFace {
  /** Positioned at the screen centre, facing +Z; attach it to the head bone. */
  readonly group = new THREE.Group();
  readonly mood = new MoodTimeline();
  private readonly eyes: Eye[] = [];
  private readonly smile: THREE.Mesh;
  private readonly oh: THREE.Mesh;
  private readonly material: THREE.MeshStandardMaterial;
  private shown: RobotMood = "neutral";
  private readonly eased = { eyeScaleX: 1, eyeScaleY: 1, eyeTilt: 0, mouthScaleX: 1, mouthScaleY: 1 };
  /** Brief overshoot when the mood changes, so new expressions pop in. */
  private pop = 0;

  constructor(screenSize: THREE.Vector3) {
    this.group.name = "RobotFace";
    const scale = screenSize.x / REFERENCE_SCREEN_HALF_WIDTH;
    const screenRadii = screenSize.clone().divideScalar(scale);
    const content = new THREE.Group();
    content.scale.setScalar(scale);
    this.group.add(content);
    this.material = new THREE.MeshStandardMaterial({
      color: 0x0b1016,
      emissive: GLOW_COLOR,
      emissiveIntensity: 2.8,
      roughness: 0.3,
    });
    this.material.name = "RobotGlow";
    this.material.userData.keepColor = true;

    /** Screen surface depth at an offset from its centre (the screen bulges like a lens). */
    const surfaceZ = (x: number, y: number) =>
      screenRadii.z * Math.sqrt(Math.max(0.05, 1 - (x / screenRadii.x) ** 2 - (y / screenRadii.y) ** 2));

    const pillGeometry = new THREE.CapsuleGeometry(0.031, 0.05, 6, 16).scale(1, 1, 0.3);
    const arcGeometry = new THREE.TorusGeometry(0.035, 0.012, 8, 18, Math.PI).translate(0, -0.014, 0).scale(1, 1, 0.6);
    for (const side of [1, -1]) {
      const pivot = new THREE.Group();
      const x = side * EYE_OFFSET_X;
      pivot.position.set(x, EYE_OFFSET_Y, surfaceZ(x, EYE_OFFSET_Y) + 0.003);
      // Turn each eye to sit flat on the curved screen.
      pivot.rotation.y = Math.atan2(x / screenRadii.x ** 2, pivot.position.z / screenRadii.z ** 2);
      const pill = this.createPart(pillGeometry, side > 0 ? "RobotEyeL" : "RobotEyeR");
      const arc = this.createPart(arcGeometry, side > 0 ? "RobotEyeArcL" : "RobotEyeArcR");
      arc.visible = false;
      pivot.add(pill, arc);
      content.add(pivot);
      this.eyes.push({ pivot, pill, arc, side });
    }

    const mouthZ = surfaceZ(0, MOUTH_OFFSET_Y) + 0.003;
    this.smile = this.createPart(
      new THREE.TorusGeometry(0.026, 0.0065, 6, 16, Math.PI).rotateZ(Math.PI).translate(0, 0.01, 0).scale(1, 1, 0.6),
      "RobotSmile",
    );
    this.oh = this.createPart(new THREE.TorusGeometry(0.014, 0.0065, 6, 16).scale(1, 1, 0.6), "RobotMouthOh");
    this.oh.visible = false;
    for (const mouth of [this.smile, this.oh]) {
      mouth.position.set(0, MOUTH_OFFSET_Y, mouthZ);
      mouth.rotation.x = Math.atan2(-MOUTH_OFFSET_Y / screenRadii.y ** 2, mouthZ / screenRadii.z ** 2);
      content.add(mouth);
    }
  }

  update(dt: number): void {
    this.mood.step(dt);
    const mood = this.mood.current;
    const pose = POSES[mood];
    if (mood !== this.shown) {
      this.shown = mood;
      this.pop = 1;
    }
    const ease = 1 - Math.exp(-POSE_RATE * dt);
    const eased = this.eased;
    eased.eyeScaleX += (pose.eyeScaleX - eased.eyeScaleX) * ease;
    eased.eyeScaleY += (pose.eyeScaleY - eased.eyeScaleY) * ease;
    eased.eyeTilt += (pose.eyeTilt - eased.eyeTilt) * ease;
    eased.mouthScaleX += (pose.mouthScaleX - eased.mouthScaleX) * ease;
    eased.mouthScaleY += (pose.mouthScaleY - eased.mouthScaleY) * ease;
    this.pop *= Math.exp(-14 * dt);

    const pill = pose.eyeShape === "pill";
    const bulge = 1 + this.pop * 0.3;
    // Arcs are already "closed" shapes, so only pill eyes blink.
    const open = pill ? Math.max(0.08, this.mood.blinkOpen) : 1;
    for (const eye of this.eyes) {
      eye.pill.visible = pill;
      eye.arc.visible = !pill;
      eye.pivot.scale.set(eased.eyeScaleX * bulge, eased.eyeScaleY * bulge * open, 1);
      eye.pill.rotation.z = eye.side * eased.eyeTilt;
      eye.arc.rotation.z = eye.side * pose.arcTurn;
    }
    this.smile.visible = pose.mouth === "smile";
    this.oh.visible = pose.mouth === "oh";
    this.smile.scale.set(eased.mouthScaleX * bulge, eased.mouthScaleY * bulge, 1);
    this.oh.scale.set(eased.mouthScaleX * bulge, eased.mouthScaleY * bulge, 1);
  }

  private createPart(geometry: THREE.BufferGeometry, name: string): THREE.Mesh {
    const mesh = new THREE.Mesh(geometry, this.material);
    mesh.name = name;
    mesh.castShadow = false;
    return mesh;
  }
}
