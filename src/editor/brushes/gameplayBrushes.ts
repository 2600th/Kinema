import { createBeaconModel } from "@level/style/beaconModel";
import { CHECKPOINT_FLAG_HIGH, createCheckpointModel, createCheckpointParts } from "@level/style/checkpointModel";
import { createCoinBodyGeometry, createCoinTrimGeometry } from "@level/style/coinModel";
import { createSpikeStripModel } from "@level/style/spikeModel";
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

/** The checkpoint as it looks once reached: pennant raised, star lit. */
function createCheckpointMarker(): THREE.Object3D {
  const model = createCheckpointModel(createCheckpointParts(), 0);
  model.flag.position.y = CHECKPOINT_FLAG_HIGH;
  model.flag.rotation.z = 0;
  model.flag.scale.x = 1;
  model.flagMaterial.color.setHex(TOY_PALETTE.mint);
  model.starMaterial.color.setHex(TOY_PALETTE.sunny);
  model.ring.visible = false;
  return model.root;
}

function createGoalMarker(): THREE.Object3D {
  return createBeaconModel().root;
}

function createSpikesMarker(): THREE.Object3D {
  const root = new THREE.Group();
  const model = createSpikeStripModel(SPIKES_FOOTPRINT.x, SPIKES_FOOTPRINT.z, 0xff7a38);
  model.position.y = 0.07;
  root.add(model);
  return root;
}

export const CoinBrush: BrushDefinition = {
  id: "coin",
  label: "Coin",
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
  category: "play",
  hint: "A flag the hero returns to after a fall.",
  marker: true,
  icon: "M6 21V4M6 4h11l-3 4 3 4H6",
  ...proxy(TOY_PALETTE.mint, [1.1, 3.7, 1.1]),
  createObject: createCheckpointMarker,
};

export const GoalBrush: BrushDefinition = {
  id: "goal",
  label: "Goal",
  category: "play",
  hint: "The beacon that finishes the level. The level uses the first one.",
  marker: true,
  icon: "M12 3l2.7 5.6 6.1.8-4.5 4.3 1.1 6.1L12 16.9 6.6 19.8l1.1-6.1L3.2 9.4l6.1-.8z",
  ...proxy(TOY_PALETTE.aqua, [1.44, 2.5, 1.44]),
  createObject: createGoalMarker,
};

export const BouncePadBrush: BrushDefinition = {
  id: "bounce",
  label: "Bounce",
  category: "play",
  hint: "A trampoline that launches the hero high.",
  icon: "M5 20h14M8 20l8-4-8-4 8-4M5 8h14",
  ...proxy(TOY_PALETTE.coral, [2.26, 0.55, 2.26]),
  createObject: createTrampolineModel,
};

export const SpikesBrush: BrushDefinition = {
  id: "spikes",
  label: "Spikes",
  category: "play",
  hint: "A hazard that costs a heart. Scale it to cover more ground.",
  marker: true,
  icon: "M3 20h18M4.5 20l3-10 3 10M13.5 20l3-10 3 10",
  ...proxy(TOY_PALETTE.tangerine, [SPIKES_FOOTPRINT.x, 0.8, SPIKES_FOOTPRINT.z]),
  createObject: createSpikesMarker,
};
