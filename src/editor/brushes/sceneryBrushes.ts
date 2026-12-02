import { CREATURE_RADIUS, CreatureRig } from "@creatures/CreatureRig";
import { createRock } from "@level/ProceduralProps";
import {
  createBalloon,
  createBush,
  createFlowerPatch,
  createGate,
  createPineTree,
  createRoundTree,
} from "@level/style/gardenKit";
import { createGrassPatch } from "@level/style/grass";
import { createToyMaterial, TOY_PALETTE } from "@level/style/toyStyle";
import * as THREE from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import type { BrushDefinition, BrushParams } from "./Brush";

/**
 * Scenery, props and creatures: the same models the built-in levels use, offered as pieces.
 * Trees, rocks and gates are solid; bushes, flowers, grass and balloons are decoration to walk
 * through; a crate can be pushed and carried; a mushroom cap is a bounce pad. Chomper and
 * Critter are markers: when the level is played the creature system walks a live one from
 * each marker.
 */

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

/**
 * Kit models share one vertex-coloured material between every instance, so they sit inside a
 * group: the piece then has no material of its own for the inspector to recolour.
 */
function kit(model: THREE.Object3D): THREE.Object3D {
  const root = new THREE.Group();
  root.add(model);
  return root;
}

function createRockPiece(): THREE.Object3D {
  const rock = createRock(3, TOY_PALETTE.rock);
  rock.scale.y = 0.8;
  return kit(rock);
}

function createMushroom(): THREE.Object3D {
  const root = new THREE.Group();
  const stem = new THREE.Mesh(
    new THREE.CylinderGeometry(0.38, 0.5, 1.5, 16),
    createToyMaterial(TOY_PALETTE.cream, { roughness: 0.5 }),
  );
  stem.position.y = 0.75;
  const cap = new THREE.Mesh(
    new THREE.SphereGeometry(0.95, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2),
    createToyMaterial(TOY_PALETTE.berry, { roughness: 0.32 }),
  );
  cap.scale.y = 0.7;
  cap.position.y = 1.45;
  root.add(stem, cap);
  // BouncePadSystem launches a hero who lands on the cap.
  root.userData.bouncePad = { strength: 12, radius: 0.9 };
  return root;
}

const CRATE_SIZE = 1.3;

function createCrate(): THREE.Object3D {
  const crate = new THREE.Mesh(
    new RoundedBoxGeometry(CRATE_SIZE, CRATE_SIZE, CRATE_SIZE, 4, CRATE_SIZE * 0.12),
    new THREE.MeshPhysicalMaterial({ color: 0x4fa8d8, roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.05 }),
  );
  // InteractableSystem offers every grabbable dynamic body to the hero's grab.
  crate.userData.grabbable = true;
  crate.userData.grabWeight = 0.6;
  return crate;
}

function createHedge(): THREE.Object3D {
  return new THREE.Mesh(new RoundedBoxGeometry(3, 1.1, 0.7, 4, 0.18), createToyMaterial(0x2fb36b, { roughness: 0.7 }));
}

/** The creature's own model, standing still, without the "!" bubble it raises when alerted. */
function createCreatureMarker(species: "chomper" | "critter", bodyColor: number): THREE.Object3D {
  const { root } = new CreatureRig({
    species,
    bodyColor,
    accentColor: TOY_PALETTE.sunny,
    radius: CREATURE_RADIUS[species],
  });
  for (const child of [...root.children]) {
    if (child instanceof THREE.Sprite) {
      child.removeFromParent();
      child.material.dispose();
    }
  }
  return root;
}

export const TreeBrush: BrushDefinition = {
  id: "tree",
  label: "Tree",
  category: "nature",
  hint: "A round tree. Solid: the hero can land on its crown.",
  collider: "mesh",
  icon: "M12 21v-7M12 14a5 5 0 1 0-4.6-7A4 4 0 0 0 8 14h8a4 4 0 0 0 .6-7",
  ...proxy(TOY_PALETTE.mint, [2.4, 4, 2.4]),
  createObject: () => kit(createRoundTree(4, 7)),
};

export const PineBrush: BrushDefinition = {
  id: "pine",
  label: "Pine",
  category: "nature",
  hint: "A pine tree. Solid.",
  collider: "mesh",
  icon: "M12 21v-4M12 3l-5 7h3l-4 7h12l-4-7h3z",
  ...proxy(TOY_PALETTE.teal, [2.2, 4.5, 2.2]),
  createObject: () => kit(createPineTree(4.5, 11)),
};

export const BushBrush: BrushDefinition = {
  id: "bush",
  label: "Bush",
  category: "nature",
  hint: "A bush to run through.",
  collider: "none",
  icon: "M4 19h16M6 19a4 4 0 0 1 2-7 4.5 4.5 0 0 1 8 0 4 4 0 0 1 2 7",
  ...proxy(TOY_PALETTE.lime, [2.2, 1.1, 1.4]),
  createObject: () => kit(createBush(1.1, 5)),
};

export const FlowersBrush: BrushDefinition = {
  id: "flowers",
  label: "Flowers",
  category: "nature",
  hint: "A patch of flowers and grass that sways. Decoration only.",
  collider: "none",
  icon: "M12 21v-9M12 8a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM8 10a2 2 0 1 0 0-4M16 10a2 2 0 1 1 0-4M9 17c-2 0-3-1-4-3M15 17c2 0 3-1 4-3",
  ...proxy(TOY_PALETTE.bubblegum, [2.4, 0.5, 2.4]),
  createObject: () => kit(createFlowerPatch(1.2, 16, 3)),
};

export const GrassBrush: BrushDefinition = {
  id: "grass",
  label: "Grass",
  category: "nature",
  hint: "A patch of lawn that rolls with the wind and parts around the hero. Lay several side by side for a meadow.",
  collider: "none",
  icon: "M4 20c1-5 1-8 0-12 3 3 4 7 4 12M10 20c0-7 1-11 3-15 1 5 1 9 0 15M16 20c0-4 1-7 4-10-1 4-1 7-1 10",
  ...proxy(TOY_PALETTE.lime, [6, 0.3, 6]),
  createObject: () => kit(createGrassPatch({ width: 6, depth: 6, color: TOY_PALETTE.lime, seed: 11, feather: 1.2 })),
};

export const RockBrush: BrushDefinition = {
  id: "rock",
  label: "Rock",
  category: "nature",
  hint: "A boulder to climb over or hide a coin behind.",
  collider: "mesh",
  icon: "M4 19l3-9 5-4 6 3 2 10z",
  ...proxy(TOY_PALETTE.rock, [2.4, 1.9, 2.4]),
  createObject: createRockPiece,
};

export const MushroomBrush: BrushDefinition = {
  id: "mushroom",
  label: "Mushroom",
  category: "nature",
  hint: "A springy mushroom: land on the cap to bounce high.",
  collider: "cylinder",
  icon: "M4 12a8 8 0 0 1 16 0zM10 12v7h4v-7",
  ...proxy(TOY_PALETTE.berry, [1.9, 2.1, 1.9]),
  createObject: createMushroom,
};

export const CrateBrush: BrushDefinition = {
  id: "crate",
  label: "Crate",
  category: "props",
  hint: "A crate the hero can push, pull and climb on.",
  physics: "dynamic",
  body: { mass: 30, linearDamping: 0.56, angularDamping: 1.2 },
  icon: "M4 7l8-4 8 4v10l-8 4-8-4zM4 7l8 4 8-4M12 11v10",
  ...proxy(TOY_PALETTE.sky, [CRATE_SIZE, CRATE_SIZE, CRATE_SIZE]),
  createObject: createCrate,
};

export const HedgeBrush: BrushDefinition = {
  id: "hedge",
  label: "Hedge",
  category: "props",
  hint: "A low wall. Creatures walk around it; the hero can hop over.",
  icon: "M3 18v-6a3 3 0 0 1 3-3h12a3 3 0 0 1 3 3v6zM8 9v9M16 9v9",
  ...proxy(0x2fb36b, [3, 1.1, 0.7]),
  createObject: createHedge,
};

export const GateBrush: BrushDefinition = {
  id: "gate",
  label: "Gate",
  category: "props",
  hint: "A striped arch to run through.",
  collider: "mesh",
  icon: "M5 21V10a7 7 0 0 1 14 0v11M5 14h2M17 14h2M12 3v2",
  ...proxy(TOY_PALETTE.coral, [4.6, 4, 0.6]),
  createObject: () => kit(createGate(4, 3.3, TOY_PALETTE.coral)),
};

export const BalloonBrush: BrushDefinition = {
  id: "balloon",
  label: "Balloon",
  category: "props",
  hint: "A hot-air balloon that bobs in the sky. Decoration only.",
  collider: "none",
  placementLift: 6,
  icon: "M12 3a6 6 0 0 0-6 6c0 3 3 6 4.5 8h3C15 15 18 12 18 9a6 6 0 0 0-6-6zM10 19h4v2h-4z",
  ...proxy(TOY_PALETTE.coral, [4.4, 7, 4.4]),
  createObject: () => kit(createBalloon(TOY_PALETTE.coral, 1)),
};

export const ChomperBrush: BrushDefinition = {
  id: "chomper",
  label: "Chomper",
  category: "creatures",
  hint: "An enemy that patrols, chases the hero and bites. Stomp it from above.",
  marker: true,
  icon: "M4 12a8 8 0 0 1 16 0zM4 12a8 8 0 0 0 16 0M7 12l1.5 2.5L10 12l2 2.5 2-2.5 1.5 2.5L17 12M9 8h.01M15 8h.01",
  ...proxy(TOY_PALETTE.berry, [1, 1, 1]),
  createObject: () => createCreatureMarker("chomper", TOY_PALETTE.berry),
};

export const CritterBrush: BrushDefinition = {
  id: "critter",
  label: "Critter",
  category: "creatures",
  hint: "A friendly critter that wanders and runs from the hero. Bounce on it for extra height.",
  marker: true,
  icon: "M12 5c4 0 6 4 6 8s-2.5 6-6 6-6-2-6-6 2-8 6-8zM9.5 11h.01M14.5 11h.01M10 15c1 1 3 1 4 0M8 5L6.5 3M16 5l1.5-2",
  ...proxy(TOY_PALETTE.aqua, [0.64, 0.64, 0.64]),
  createObject: () => createCreatureMarker("critter", TOY_PALETTE.aqua),
};
