import * as THREE from "three";
import { createStarGeometry } from "./starGeometry";
import { createToyMaterial, TOY_PALETTE } from "./toyStyle";

/**
 * Checkpoint flag post: a turned plinth, a candy-striped pole like the start gate's, a gold
 * finial with a star above it, and a swallow-tailed pennant that waits lowered and is raised
 * when the hero arrives. CheckpointManager animates the parts this returns.
 */

export const CHECKPOINT_POLE_HEIGHT = 2.6;
/** Where the pennant hangs while waiting, and where it flies once raised (metres up the post). */
export const CHECKPOINT_FLAG_LOW = 0.78;
export const CHECKPOINT_FLAG_HIGH = CHECKPOINT_POLE_HEIGHT - 0.42;
/** Share of its length the pennant shows while it waits, furled, so it clears the ground. */
export const CHECKPOINT_FLAG_FURLED = 0.35;
/** Resting height of the star's centre. */
export const CHECKPOINT_STAR_HEIGHT = CHECKPOINT_POLE_HEIGHT + 0.68;
/** Radius of the ground ring at scale 1. */
export const CHECKPOINT_RING_RADIUS = 1.32;
export const CHECKPOINT_IDLE_COLOR = 0x7fb2ff;
export const CHECKPOINT_STAR_IDLE_COLOR = 0xdfe6f2;

const POLE_RADIUS = 0.095;
const PLINTH_TOP = 0.34;
const STRIPES = 4;

/** Geometry and materials every checkpoint shares. */
export interface CheckpointParts {
  plinth: THREE.BufferGeometry;
  band: THREE.BufferGeometry;
  pole: THREE.BufferGeometry;
  stripe: THREE.BufferGeometry;
  finial: THREE.BufferGeometry;
  collar: THREE.BufferGeometry;
  flag: THREE.BufferGeometry;
  emblem: THREE.BufferGeometry;
  star: THREE.BufferGeometry;
  ring: THREE.BufferGeometry;
  white: THREE.MeshStandardMaterial;
  coral: THREE.MeshStandardMaterial;
  gold: THREE.MeshStandardMaterial;
}

/** One checkpoint's meshes, with the parts and materials that animate picked out. */
export interface CheckpointModel {
  root: THREE.Group;
  flag: THREE.Object3D;
  star: THREE.Mesh;
  ring: THREE.Mesh;
  flagMaterial: THREE.MeshStandardMaterial;
  starMaterial: THREE.MeshStandardMaterial;
  ringMaterial: THREE.MeshStandardMaterial;
}

/** A swallow-tailed pennant hanging off the +X side of the pole, hinged at x = 0. */
function createFlagGeometry(): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(0, 0.42);
  shape.lineTo(1.42, 0.34);
  shape.lineTo(1.1, 0);
  shape.lineTo(1.42, -0.34);
  shape.lineTo(0, -0.42);
  shape.closePath();
  return new THREE.ExtrudeGeometry(shape, {
    depth: 0.04,
    bevelEnabled: true,
    bevelSize: 0.012,
    bevelThickness: 0.012,
    bevelSegments: 1,
  }).translate(0, 0, -0.02);
}

/** Turned-wood profile of the plinth: a wide foot, a shoulder, a neck the pole stands in. */
function createPlinthGeometry(): THREE.BufferGeometry {
  const profile: [number, number][] = [
    [0, 0],
    [0.5, 0],
    [0.56, 0.04],
    [0.56, 0.14],
    [0.5, 0.2],
    [0.3, 0.24],
    [0.2, 0.3],
    [0.17, PLINTH_TOP],
    [0, PLINTH_TOP],
  ];
  return new THREE.LatheGeometry(
    profile.map(([r, y]) => new THREE.Vector2(r, y)),
    28,
  );
}

export function createCheckpointParts(): CheckpointParts {
  return {
    plinth: createPlinthGeometry(),
    band: new THREE.TorusGeometry(0.55, 0.045, 10, 32).rotateX(Math.PI / 2),
    pole: new THREE.CylinderGeometry(POLE_RADIUS, POLE_RADIUS, CHECKPOINT_POLE_HEIGHT, 16),
    stripe: new THREE.CylinderGeometry(POLE_RADIUS + 0.008, POLE_RADIUS + 0.008, 0.24, 16),
    finial: new THREE.SphereGeometry(0.15, 18, 14),
    collar: new THREE.TorusGeometry(POLE_RADIUS + 0.02, 0.035, 8, 20).rotateX(Math.PI / 2),
    flag: createFlagGeometry(),
    emblem: createStarGeometry(0.17, 0.05),
    star: createStarGeometry(0.4, 0.14),
    ring: new THREE.TorusGeometry(CHECKPOINT_RING_RADIUS, 0.07, 8, 40),
    white: createToyMaterial(TOY_PALETTE.white, { roughness: 0.35 }),
    coral: createToyMaterial(TOY_PALETTE.coral, { roughness: 0.4 }),
    gold: createToyMaterial(TOY_PALETTE.sunny, { roughness: 0.3 }),
  };
}

export function disposeCheckpointParts(parts: CheckpointParts): void {
  for (const part of Object.values(parts)) part.dispose();
}

/**
 * Build one checkpoint standing on its local origin. `ringScale` sizes the ground ring to the
 * checkpoint's trigger radius.
 */
export function createCheckpointModel(parts: CheckpointParts, ringScale = 1): CheckpointModel {
  const root = new THREE.Group();
  root.name = "CheckpointPost";

  const flagMaterial = createToyMaterial(CHECKPOINT_IDLE_COLOR, { roughness: 0.5 });
  const starMaterial = createToyMaterial(CHECKPOINT_STAR_IDLE_COLOR, {
    roughness: 0.28,
    emissive: TOY_PALETTE.sunny,
    emissiveIntensity: 0,
  });
  const ringMaterial = new THREE.MeshStandardMaterial({
    color: CHECKPOINT_IDLE_COLOR,
    emissive: CHECKPOINT_IDLE_COLOR,
    emissiveIntensity: 0.35,
    roughness: 0.5,
    transparent: true,
    opacity: 0.85,
  });

  const plinth = new THREE.Mesh(parts.plinth, parts.white);
  const band = new THREE.Mesh(parts.band, parts.coral);
  band.position.y = 0.09;
  const pole = new THREE.Mesh(parts.pole, parts.white);
  pole.position.y = PLINTH_TOP + CHECKPOINT_POLE_HEIGHT / 2 - 0.04;
  root.add(plinth, band, pole);
  // Candy stripes up the pole, the same red and white as the start gate's posts.
  const poleBottom = PLINTH_TOP + 0.1;
  const poleSpan = CHECKPOINT_POLE_HEIGHT - 0.3;
  for (let i = 0; i < STRIPES; i++) {
    const stripe = new THREE.Mesh(parts.stripe, parts.coral);
    stripe.position.y = poleBottom + ((i + 0.5) / STRIPES) * poleSpan;
    root.add(stripe);
  }
  const collar = new THREE.Mesh(parts.collar, parts.gold);
  collar.position.y = CHECKPOINT_POLE_HEIGHT + 0.2;
  const finial = new THREE.Mesh(parts.finial, parts.gold);
  finial.position.y = CHECKPOINT_POLE_HEIGHT + 0.3;
  const star = new THREE.Mesh(parts.star, starMaterial);
  star.position.y = CHECKPOINT_STAR_HEIGHT;

  const flag = new THREE.Group();
  flag.position.set(POLE_RADIUS, CHECKPOINT_FLAG_LOW, 0);
  flag.rotation.z = -1.15;
  flag.scale.x = CHECKPOINT_FLAG_FURLED;
  const cloth = new THREE.Mesh(parts.flag, flagMaterial);
  const emblem = new THREE.Mesh(parts.emblem, parts.white);
  emblem.position.x = 0.5;
  flag.add(cloth, emblem);

  const ring = new THREE.Mesh(parts.ring, ringMaterial);
  ring.rotation.x = Math.PI / 2;
  ring.position.y = 0.03;
  ring.scale.setScalar(ringScale);

  root.add(collar, finial, star, flag, ring);
  root.traverse((child) => {
    if (child instanceof THREE.Mesh && child !== ring) child.castShadow = true;
  });
  plinth.receiveShadow = true;
  return { root, flag, star, ring, flagMaterial, starMaterial, ringMaterial };
}
