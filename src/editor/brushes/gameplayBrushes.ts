import { createCoinBodyGeometry, createCoinTrimGeometry } from "@level/style/coinModel";
import { createToyMaterial, TOY_PALETTE } from "@level/style/toyStyle";
import { createTrampolineModel } from "@level/style/trampolineModel";
import * as THREE from "three";
import type { BrushDefinition, BrushParams } from "./Brush";

/**
 * Gameplay pieces. Coin, Checkpoint, Goal and Spikes are markers: in the editor they are a
 * stand-in model, and when the level is played the matching game system puts the real,
 * animated object where each marker stands. The Bounce pad is a real object in both.
 */

/** Footprint of one Spikes piece at scale 1, in metres. */
export const SPIKES_FOOTPRINT = { x: 3, z: 1.5 } as const;

const identityTransform = (params: BrushParams) => ({
  position: params.anchor.clone(),
  quaternion: new THREE.Quaternion(),
  scale: new THREE.Vector3(1, 1, 1),
});

/** Brushes built by createObject still expose a proxy shape for code that asks for one. */
const proxy = (color: number, size: [number, number, number]) => ({
  buildPreviewGeometry: (): THREE.BufferGeometry => new THREE.BoxGeometry(size[0], size[1], size[2]),
  computeTransform: identityTransform,
  getDefaultMaterial: (): THREE.MeshStandardMaterial => createToyMaterial(color),
});

function createCoinMarker(): THREE.Object3D {
  const root = new THREE.Group();
  const gold = new THREE.MeshStandardMaterial({ color: 0xffc93c, roughness: 0.3, metalness: 0.55 });
  const trim = new THREE.MeshStandardMaterial({ color: 0xfff1a8, roughness: 0.25, metalness: 0.6 });
  const body = new THREE.Mesh(createCoinBodyGeometry(), gold);
  const detail = new THREE.Mesh(createCoinTrimGeometry(), trim);
  // The coin's axis is +Y; lay it on its side so its face looks along the level.
  body.rotation.x = Math.PI / 2;
  detail.rotation.x = Math.PI / 2;
  root.add(body, detail);
  return root;
}

function createCheckpointMarker(): THREE.Object3D {
  const root = new THREE.Group();
  const white = createToyMaterial(TOY_PALETTE.white);
  const mint = createToyMaterial(TOY_PALETTE.mint, { emissive: TOY_PALETTE.mint, emissiveIntensity: 0.25 });
  const base = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.5, 0.16, 24), white);
  base.position.y = 0.08;
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 2.4, 10), white);
  pole.position.y = 1.36;
  const knob = new THREE.Mesh(new THREE.SphereGeometry(0.1, 12, 10), mint);
  knob.position.y = 2.6;
  const pennantShape = new THREE.Shape();
  pennantShape.moveTo(0, 0);
  pennantShape.lineTo(0.9, 0);
  pennantShape.lineTo(0.66, -0.26);
  pennantShape.lineTo(0.9, -0.52);
  pennantShape.lineTo(0, -0.52);
  pennantShape.closePath();
  const pennant = new THREE.Mesh(new THREE.ExtrudeGeometry(pennantShape, { depth: 0.03, bevelEnabled: false }), mint);
  pennant.position.set(0.05, 2.48, -0.015);
  root.add(base, pole, knob, pennant);
  return root;
}

function createGoalMarker(): THREE.Object3D {
  const root = new THREE.Group();
  const pedestal = new THREE.Mesh(
    new THREE.CylinderGeometry(0.5, 0.6, 0.8, 16),
    new THREE.MeshStandardMaterial({ color: 0x5e6779, roughness: 0.8 }),
  );
  pedestal.position.y = 0.4;
  const glow = new THREE.MeshStandardMaterial({
    color: 0x9be8ff,
    emissive: 0x46d6e8,
    emissiveIntensity: 0.8,
    roughness: 0.3,
  });
  const orb = new THREE.Mesh(new THREE.SphereGeometry(0.3, 20, 16), glow);
  orb.position.y = 1.1;
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.48, 0.05, 12, 40), glow);
  ring.position.y = 1.1;
  root.add(pedestal, orb, ring);
  return root;
}

function createSpikesMarker(): THREE.Object3D {
  const root = new THREE.Group();
  const base = new THREE.Mesh(
    new THREE.BoxGeometry(SPIKES_FOOTPRINT.x, 0.14, SPIKES_FOOTPRINT.z),
    new THREE.MeshStandardMaterial({ color: 0x1c2431, roughness: 0.42, metalness: 0.78 }),
  );
  base.position.y = 0.07;
  root.add(base);
  const accent = new THREE.MeshStandardMaterial({
    color: 0xff7a38,
    emissive: 0xff7a38,
    emissiveIntensity: 0.6,
    roughness: 0.28,
  });
  const cone = new THREE.ConeGeometry(0.18, 0.72, 4);
  for (let row = -1; row <= 1; row++) {
    for (let i = 0; i < 3; i++) {
      const spike = new THREE.Mesh(cone, accent);
      spike.position.set((i - 1) * 1.1, 0.44, row * 0.28 * (SPIKES_FOOTPRINT.z - 0.55));
      spike.rotation.y = ((i + row + 1) % 2) * (Math.PI / 4);
      root.add(spike);
    }
  }
  return root;
}

export const CoinBrush: BrushDefinition = {
  id: "coin",
  label: "Coin",
  shortcut: "",
  category: "play",
  hint: "A coin to collect. Ten of them restore a heart.",
  marker: true,
  placementLift: 0.8,
  icon: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 7.5a4.5 4.5 0 1 0 0 9 4.5 4.5 0 0 0 0-9z",
  ...proxy(TOY_PALETTE.sunny, [0.84, 0.84, 0.1]),
  createObject: createCoinMarker,
};

export const CheckpointBrush: BrushDefinition = {
  id: "checkpoint",
  label: "Checkpoint",
  shortcut: "",
  category: "play",
  hint: "A flag the hero returns to after a fall.",
  marker: true,
  icon: "M6 21V4M6 4h11l-3 4 3 4H6",
  ...proxy(TOY_PALETTE.mint, [1, 2.7, 1]),
  createObject: createCheckpointMarker,
};

export const GoalBrush: BrushDefinition = {
  id: "goal",
  label: "Goal",
  shortcut: "",
  category: "play",
  hint: "The beacon that finishes the level. The level uses the first one.",
  marker: true,
  icon: "M12 3l2.7 5.6 6.1.8-4.5 4.3 1.1 6.1L12 16.9 6.6 19.8l1.1-6.1L3.2 9.4l6.1-.8z",
  ...proxy(TOY_PALETTE.aqua, [1.2, 1.6, 1.2]),
  createObject: createGoalMarker,
};

export const BouncePadBrush: BrushDefinition = {
  id: "bounce",
  label: "Bounce",
  shortcut: "",
  category: "play",
  hint: "A trampoline that launches the hero high.",
  icon: "M5 20h14M8 20l8-4-8-4 8-4M5 8h14",
  ...proxy(TOY_PALETTE.coral, [2.26, 0.55, 2.26]),
  createObject: createTrampolineModel,
};

export const SpikesBrush: BrushDefinition = {
  id: "spikes",
  label: "Spikes",
  shortcut: "",
  category: "play",
  hint: "A hazard that costs a heart. Scale it to cover more ground.",
  marker: true,
  icon: "M3 20h18M4.5 20l3-10 3 10M13.5 20l3-10 3 10",
  ...proxy(TOY_PALETTE.tangerine, [SPIKES_FOOTPRINT.x, 0.8, SPIKES_FOOTPRINT.z]),
  createObject: createSpikesMarker,
};
