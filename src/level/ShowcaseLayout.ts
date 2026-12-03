import type { SpawnPointData } from "@core/types";
import * as THREE from "three";

const SHOWCASE_STATION_SHIFT_Z = 50;

export const SHOWCASE_LAYOUT = {
  centerZ: 0,
  hall: {
    width: 60,
    // Long enough to host multiple feature bays + reserved space.
    length: 520,
  },
  bay: {
    // Bay pedestals are shallow stages placed on top of the hall floor.
    // Keep these numbers in one place so both procedural geometry and runtime
    // interactables can align consistently.
    pedestalY: -0.85,
    pedestalHeight: 0.35,
    pedestalLength: 14,
    // Total bay visual width is (hallWidth - widthInset).
    widthInset: 6,
  },
  stations: {
    steps: 170 + SHOWCASE_STATION_SHIFT_Z,
    slopes: 140 + SHOWCASE_STATION_SHIFT_Z,
    movement: 110 + SHOWCASE_STATION_SHIFT_Z, // ladder + crouch + rope
    doubleJump: 80 + SHOWCASE_STATION_SHIFT_Z,
    grab: 50 + SHOWCASE_STATION_SHIFT_Z,
    throw: 20 + SHOWCASE_STATION_SHIFT_Z,
    door: -10 + SHOWCASE_STATION_SHIFT_Z,
    vehicles: -40 + SHOWCASE_STATION_SHIFT_Z,
    platformsMoving: -80 + SHOWCASE_STATION_SHIFT_Z,
    platformsPhysics: -120 + SHOWCASE_STATION_SHIFT_Z,
    materials: -160 + SHOWCASE_STATION_SHIFT_Z,
    vfx: -200 + SHOWCASE_STATION_SHIFT_Z,
    navigation: -240 + SHOWCASE_STATION_SHIFT_Z,
    portals: -270 + SHOWCASE_STATION_SHIFT_Z,
    // Not a corridor bay: the Sky Garden Run course, built only when picked on its own.
    adventure: -360,
  },
} as const;

export type ShowcaseStationKey = keyof typeof SHOWCASE_LAYOUT.stations;
/** The designed course; every other station is a feature bay along the corridor. */
export const SHOWCASE_COURSE_KEY = "adventure";
export type ShowcaseBayKey = Exclude<ShowcaseStationKey, typeof SHOWCASE_COURSE_KEY>;

export function isShowcaseStationKey(value: string): value is ShowcaseStationKey {
  return Object.hasOwn(SHOWCASE_LAYOUT.stations, value);
}
export type ShowcaseReviewSpawnKey = ShowcaseStationKey | "entrance" | "overviewMid" | "overviewEnd";
export const SHOWCASE_ENTRANCE_START_Z = SHOWCASE_LAYOUT.stations.steps + 14;

// Corridor order from entrance (positive Z) to end wall (negative Z).
export const SHOWCASE_STATION_ORDER: ShowcaseBayKey[] = [
  "steps",
  "slopes",
  "movement",
  "doubleJump",
  "grab",
  "throw",
  "door",
  "vehicles",
  "platformsMoving",
  "platformsPhysics",
  "materials",
  "vfx",
  "navigation",
  "portals",
];

/** Menu titles and one-line pitches for each station, in the same words as the in-world signs. */
export const SHOWCASE_STATION_INFO: Record<ShowcaseStationKey, { title: string; blurb: string }> = {
  steps: { title: "Steps & Autostep", blurb: "Stairs climbed automatically" },
  slopes: { title: "Slopes", blurb: "Walkable, steep and slide-off angles" },
  movement: { title: "Ladder, Crouch & Rope", blurb: "Climb, duck under and swing" },
  doubleJump: { title: "Double Jump", blurb: "Multi-tier jump platforms" },
  grab: { title: "Grab & Pull", blurb: "Grab heavy blocks and drag them" },
  throw: { title: "Pick Up & Throw", blurb: "Toss crates at target stacks" },
  door: { title: "Door & Beacon", blurb: "Swing a door, switch on a beacon" },
  vehicles: { title: "Vehicles", blurb: "Drive a toy car, fly a drone" },
  platformsMoving: { title: "Moving Platforms", blurb: "Side, elevating and rotating rides" },
  platformsPhysics: { title: "Physics Platforms", blurb: "Boost pads and a rolling drum" },
  materials: { title: "Materials", blurb: "Jelly, glass, chrome, gold and neon toys" },
  vfx: { title: "Visual Effects", blurb: "Bubbles, a campfire, confetti and a rain cloud" },
  navigation: { title: "Creature Garden", blurb: "Navmesh critters, chompers to stomp" },
  portals: { title: "Warp Rings", blurb: "Live portals that keep your momentum" },
  adventure: { title: "Sky Garden Run", blurb: "Hop, ride, push, swing and stomp your way to the summit" },
};

export const STATION_SPAWN_OVERRIDES: Partial<
  Record<
    ShowcaseStationKey,
    {
      offset?: [number, number, number];
      rotation?: [number, number, number];
    }
  >
> = {
  steps: { offset: [0, 0, 2] },
  slopes: { offset: [0, 0, 2] },
  movement: { offset: [4, 0, 2] },
  doubleJump: { offset: [0, 0, 4] },
  grab: { offset: [0, 0, 2] },
  throw: { offset: [0, 0, 4] },
  door: { offset: [0, 0, 4] },
  vehicles: { offset: [0, 0, 4] },
  platformsMoving: { offset: [0, 1, 2] },
  platformsPhysics: { offset: [0, 1, 2] },
  materials: { offset: [0, 0, 2] },
  vfx: { offset: [0, 0, 2] },
  navigation: { offset: [0, 0, 4] },
  portals: { offset: [0, 0, 4] },
  // Stations spawn 10 m in front of their origin; the course starts on its first island.
  adventure: { offset: [0, 0, -7.5] },
};

export function getShowcaseStationZ(key: ShowcaseStationKey): number {
  return SHOWCASE_LAYOUT.centerZ + SHOWCASE_LAYOUT.stations[key];
}

export function getShowcaseBayTopY(): number {
  return SHOWCASE_LAYOUT.bay.pedestalY + SHOWCASE_LAYOUT.bay.pedestalHeight * 0.5;
}

export interface ShowcaseReviewSpawn {
  key: ShowcaseReviewSpawnKey;
  label: string;
  station: ShowcaseStationKey | null;
  offset: [number, number, number];
  rotation: [number, number, number];
  cameraYaw: number;
  cameraPitch: number;
}

const REVIEW_GROUND_Y = getShowcaseBayTopY() + 0.325;

export const PROCEDURAL_REVIEW_SPAWNS: Record<ShowcaseReviewSpawnKey, ShowcaseReviewSpawn> = {
  entrance: {
    key: "entrance",
    label: "Corridor Entrance",
    station: null,
    offset: [0, REVIEW_GROUND_Y, SHOWCASE_ENTRANCE_START_Z],
    rotation: [0, 0, 0],
    cameraYaw: 0,
    cameraPitch: -0.1,
  },
  overviewMid: {
    key: "overviewMid",
    label: "Mid Corridor Overview",
    station: null,
    offset: [6, REVIEW_GROUND_Y, 44],
    rotation: [0, Math.PI * 0.82, 0],
    cameraYaw: -0.18,
    cameraPitch: -0.12,
  },
  overviewEnd: {
    key: "overviewEnd",
    label: "Deep Corridor Overview",
    station: null,
    offset: [-6, REVIEW_GROUND_Y, -168],
    rotation: [0, 0.12, 0],
    cameraYaw: 0.12,
    cameraPitch: -0.12,
  },
  steps: {
    key: "steps",
    label: "Steps Bay",
    station: "steps",
    offset: [0, REVIEW_GROUND_Y, 9.5],
    rotation: [0, 0, 0],
    cameraYaw: 0,
    cameraPitch: -0.18,
  },
  slopes: {
    key: "slopes",
    label: "Slopes Bay",
    station: "slopes",
    offset: [0, REVIEW_GROUND_Y, 9.2],
    rotation: [0, 0, 0],
    cameraYaw: 0,
    cameraPitch: -0.2,
  },
  movement: {
    key: "movement",
    label: "Movement Bay",
    station: "movement",
    offset: [0, REVIEW_GROUND_Y, 10.4],
    rotation: [0, 0.08, 0],
    cameraYaw: 0.08,
    cameraPitch: -0.2,
  },
  doubleJump: {
    key: "doubleJump",
    label: "Double Jump Bay",
    station: "doubleJump",
    offset: [-2.5, REVIEW_GROUND_Y, 9.2],
    rotation: [0, 0.12, 0],
    cameraYaw: 0.12,
    cameraPitch: -0.26,
  },
  grab: {
    key: "grab",
    label: "Grab Bay",
    station: "grab",
    offset: [0, REVIEW_GROUND_Y, 9.0],
    rotation: [0, 0, 0],
    cameraYaw: 0,
    cameraPitch: -0.18,
  },
  throw: {
    key: "throw",
    label: "Throw Bay",
    station: "throw",
    offset: [0, REVIEW_GROUND_Y, 8.9],
    rotation: [0, 0, 0],
    cameraYaw: 0,
    cameraPitch: -0.2,
  },
  door: {
    key: "door",
    label: "Door Bay",
    station: "door",
    offset: [0, REVIEW_GROUND_Y, 9.0],
    rotation: [0, 0, 0],
    cameraYaw: 0,
    cameraPitch: -0.18,
  },
  vehicles: {
    key: "vehicles",
    label: "Vehicles Bay",
    station: "vehicles",
    offset: [0, REVIEW_GROUND_Y, 9.4],
    rotation: [0, 0, 0],
    cameraYaw: 0,
    cameraPitch: -0.17,
  },
  platformsMoving: {
    key: "platformsMoving",
    label: "Moving Platforms Bay",
    station: "platformsMoving",
    offset: [-4.5, REVIEW_GROUND_Y, 13.2],
    rotation: [0, 0.12, 0],
    cameraYaw: 0.12,
    cameraPitch: -0.16,
  },
  platformsPhysics: {
    key: "platformsPhysics",
    label: "Physics Platforms Bay",
    station: "platformsPhysics",
    offset: [5, REVIEW_GROUND_Y, 13.2],
    rotation: [0, -0.08, 0],
    cameraYaw: -0.08,
    cameraPitch: -0.16,
  },
  materials: {
    key: "materials",
    label: "Materials Bay",
    station: "materials",
    offset: [0, REVIEW_GROUND_Y, 8.8],
    rotation: [0, 0, 0],
    cameraYaw: 0,
    cameraPitch: -0.18,
  },
  vfx: {
    key: "vfx",
    label: "VFX Bay",
    station: "vfx",
    offset: [0, REVIEW_GROUND_Y, 8.8],
    rotation: [0, 0, 0],
    cameraYaw: 0,
    cameraPitch: -0.22,
  },
  adventure: {
    key: "adventure",
    label: "Sky Garden Run",
    station: "adventure",
    offset: [0, REVIEW_GROUND_Y, 2.5],
    rotation: [0, 0, 0],
    cameraYaw: 0,
    cameraPitch: -0.18,
  },
  navigation: {
    key: "navigation",
    label: "Navigation Bay",
    station: "navigation",
    offset: [0, REVIEW_GROUND_Y, 9.1],
    rotation: [0, 0, 0],
    cameraYaw: 0,
    cameraPitch: -0.18,
  },
  portals: {
    key: "portals",
    label: "Warp Rings",
    station: "portals",
    offset: [0, REVIEW_GROUND_Y, 11.8],
    rotation: [0, 0, 0],
    cameraYaw: 0,
    cameraPitch: -0.18,
  },
};

export const PROCEDURAL_REVIEW_SPAWN_ORDER: ShowcaseReviewSpawnKey[] = [
  "entrance",
  "overviewMid",
  "steps",
  "slopes",
  "movement",
  "doubleJump",
  "grab",
  "throw",
  "door",
  "vehicles",
  "platformsMoving",
  "platformsPhysics",
  "materials",
  "vfx",
  "navigation",
  "portals",
  "overviewEnd",
];

export interface ResolvedReviewSpawn {
  key: ShowcaseReviewSpawnKey;
  label: string;
  spawn: SpawnPointData;
  cameraYaw: number;
  cameraPitch: number;
}

export function resolveProceduralReviewSpawn(key: string): ResolvedReviewSpawn | null {
  const reviewSpawn = PROCEDURAL_REVIEW_SPAWNS[key as ShowcaseReviewSpawnKey];
  if (!reviewSpawn) return null;

  const baseZ = reviewSpawn.station ? getShowcaseStationZ(reviewSpawn.station) : 0;
  const [x, y, z] = reviewSpawn.offset;
  const [rx, ry, rz] = reviewSpawn.rotation;

  return {
    key: reviewSpawn.key,
    label: reviewSpawn.label,
    spawn: {
      position: new THREE.Vector3(x, y, baseZ + z),
      rotation: new THREE.Euler(rx, ry, rz),
    },
    cameraYaw: reviewSpawn.cameraYaw,
    cameraPitch: reviewSpawn.cameraPitch,
  };
}
