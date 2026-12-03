/**
 * Sky Garden Run: a designed course that strings the package's mechanics into one level with
 * a beginning, a build-up and a finale.
 *
 *   Act 1  hop the stepping stones -> ride the ferry -> push a crate to climb the ledge ->
 *          swing over the gap -> cross the creature garden -> bounce up to the bridge
 *   Act 2  thread the spikes -> climb the lifts to the lookout -> run down the ramp ->
 *          crouch through the tunnel -> ride the elevator
 *   Act 3  climb the tower ladder -> bounce pad to pad -> light the beacon on the summit
 *
 * Everything here is plain data in course-local coordinates (x right, y above the start
 * island's top, z along the route with onward = negative), so the layout can be unit-tested
 * for reachability and the builder and runtime systems read the same numbers.
 */
export type CourseVec = readonly [x: number, y: number, z: number];

/** World height of the start island's top; course-local y is measured from here. */
export const ADVENTURE_GROUND_Y = -1;

export type AdventureColor = "cream" | "sky" | "lime" | "sunny" | "teal" | "coral" | "lilac" | "mint";

export interface AdventurePlatform {
  name: string;
  /** Width, thickness, depth (m). */
  size: CourseVec;
  /** Centre of the top face. */
  top: CourseVec;
  color: AdventureColor;
  /** Moving platforms slide along one axis about `top`: sin(time * speed) * amplitude. */
  ride?: { axis: "x" | "y"; amplitude: number; speed: number };
  /** Floating-island dressing: `rock` hangs a tapered underside, `plain` leaves the slab bare. */
  dressing?: "rock" | "plain";
}

/** How the hero gets from one platform of the route to the next. */
/** `ramp`, `ladder` and `bounce` links are built from the set pieces below, not from the gap between tops. */
export type AdventureLink = "jump" | "ride" | "crate" | "rope" | "walk" | "bounce" | "ramp" | "ladder";

const island = (name: string, size: CourseVec, top: CourseVec, color: AdventureColor): AdventurePlatform => ({
  name,
  size,
  top,
  color,
});

export const ADVENTURE_LEDGE_TOP = 5;
export const ADVENTURE_GARDEN_TOP = 1;
const BRIDGE_TOP = 4.6;
const LOOKOUT_TOP = 7.2;
const WORKS_TOP = 3.2;
const TOWER_DECK_TOP = 8.2;
const TOWER_TOP = 13.4;
const SUMMIT_TOP = 16.2;

export const ADVENTURE_PLATFORMS: readonly AdventurePlatform[] = [
  island("Start", [10, 1.2, 10], [0, 0, 0], "cream"),
  island("Stone1", [3, 0.6, 3], [0, 0.3, -8.5], "sky"),
  island("Stone2", [3, 0.6, 3], [-2.6, 0.7, -12.4], "sky"),
  island("Stone3", [3, 0.6, 3], [-5, 1.1, -16.4], "sky"),
  island("Stone4", [3, 0.6, 3], [-6, 1.5, -20.4], "sky"),
  island("Landing", [6, 1.2, 6], [-6, 1.5, -26], "lime"),
  { ...island("Ferry", [3, 0.4, 3], [2.5, 1.5, -26], "sunny"), ride: { axis: "x", amplitude: 4, speed: 0.7 } },
  island("Puzzle", [8, 1.2, 12], [12, 1.5, -31], "teal"),
  island("Ledge", [8, 4.4, 3], [12, ADVENTURE_LEDGE_TOP, -38.5], "coral"),
  island("Garden", [41, 1.4, 13], [0, ADVENTURE_GARDEN_TOP - 0.02, -53], "mint"),
  island("Perch", [4, 0.6, 4], [0, BRIDGE_TOP, -62.5], "lilac"),
  island("Bridge", [3, 0.6, 16], [0, BRIDGE_TOP, -72.5], "cream"),
  { ...island("Lift1", [3, 0.4, 3], [0, 5.1, -83.6], "sunny"), ride: { axis: "y", amplitude: 0.5, speed: 1.1 } },
  { ...island("Lift2", [3, 0.4, 3], [2.6, 5.9, -87.6], "sunny"), ride: { axis: "x", amplitude: 1.2, speed: 0.9 } },
  { ...island("Lift3", [3, 0.4, 3], [0, 6.6, -91.6], "sunny"), ride: { axis: "y", amplitude: 0.5, speed: 1.3 } },
  island("Lookout", [9, 1.2, 9], [0, LOOKOUT_TOP, -99.5], "lime"),
  { ...island("Works", [3, 1, 13.8], [0, WORKS_TOP, -124.9], "teal"), dressing: "plain" },
  island("Dock", [6, 1, 6], [0, WORKS_TOP, -134.8], "lilac"),
  {
    ...island("Elevator", [3.4, 0.4, 3.4], [0, 5.7, -141.5], "sunny"),
    ride: { axis: "y", amplitude: 2.5, speed: 0.6 },
  },
  island("TowerDeck", [8, 1.2, 6], [0, TOWER_DECK_TOP, -147.4], "sky"),
  { ...island("Tower", [8, TOWER_TOP - TOWER_DECK_TOP + 1.2, 4], [0, TOWER_TOP, -152.4], "coral"), dressing: "plain" },
  island("Pad1", [3, 0.6, 3], [0, 11.4, -158.8], "mint"),
  island("Pad2", [3, 0.6, 3], [3.5, 13, -168], "mint"),
  island("Pad3", [3, 0.6, 3], [-3.5, 14.6, -176], "mint"),
  island("Summit", [11, 1.2, 11], [0, SUMMIT_TOP, -186.5], "cream"),
];

/** A side island off the garden's west edge: nothing sends the hero there but curiosity. */
export const ADVENTURE_SECRET_ISLAND: AdventurePlatform = island("Nook", [4, 0.8, 4], [-25, 1.3, -53], "lilac");

/** The route in order, with how each platform is reached from the one before. */
export const ADVENTURE_ROUTE: ReadonlyArray<{ platform: string; link: AdventureLink }> = [
  { platform: "Start", link: "walk" },
  { platform: "Stone1", link: "jump" },
  { platform: "Stone2", link: "jump" },
  { platform: "Stone3", link: "jump" },
  { platform: "Stone4", link: "jump" },
  { platform: "Landing", link: "jump" },
  { platform: "Ferry", link: "ride" },
  { platform: "Puzzle", link: "ride" },
  { platform: "Ledge", link: "crate" },
  { platform: "Garden", link: "rope" },
  { platform: "Perch", link: "bounce" },
  { platform: "Bridge", link: "walk" },
  { platform: "Lift1", link: "jump" },
  { platform: "Lift2", link: "jump" },
  { platform: "Lift3", link: "jump" },
  { platform: "Lookout", link: "jump" },
  { platform: "Works", link: "ramp" },
  { platform: "Dock", link: "walk" },
  { platform: "Elevator", link: "jump" },
  { platform: "TowerDeck", link: "jump" },
  { platform: "Tower", link: "ladder" },
  { platform: "Pad1", link: "jump" },
  { platform: "Pad2", link: "bounce" },
  { platform: "Pad3", link: "bounce" },
  { platform: "Summit", link: "bounce" },
];

/** The crate that makes the ledge climbable: a single jump onto it, a double jump off it. */
export const ADVENTURE_CRATE = { size: 1.3, position: [12, 1.5 + 0.65, -30] as CourseVec };
/** Rope hung just past the ledge; swing out and let go over the garden. */
export const ADVENTURE_ROPE_ANCHOR: CourseVec = [12, ADVENTURE_LEDGE_TOP + 6.2, -40.9];
/** Centre of the creature garden's navmesh platform. */
export const ADVENTURE_GARDEN_CENTER: CourseVec = [0, ADVENTURE_GARDEN_TOP, -53];
/** Trampolines: the one in the garden, then one on each pad of the final bounce chain. */
export const ADVENTURE_TRAMPOLINES: readonly CourseVec[] = [
  [0, ADVENTURE_GARDEN_TOP, -57.4],
  [0, 11.4, -158.8],
  [3.5, 13, -168],
  [-3.5, 14.6, -176],
];
export const ADVENTURE_BEACON: CourseVec = [0, SUMMIT_TOP, -188.4];

/** The run down from the lookout: a ramp between two top-surface points. */
export const ADVENTURE_RAMP = {
  width: 4,
  thickness: 0.4,
  from: [0, LOOKOUT_TOP, -104] as CourseVec,
  to: [0, WORKS_TOP, -118] as CourseVec,
};
/** Floor-centre of the low tunnel on the works deck (9.6 m long, crouch to pass). */
export const ADVENTURE_TUNNEL: CourseVec = [0, WORKS_TOP, -125];
/** Foot of the ladder up the tower's front face, and how far it climbs. */
export const ADVENTURE_LADDER = {
  base: [0, TOWER_DECK_TOP, -150.25] as CourseVec,
  height: TOWER_TOP - TOWER_DECK_TOP,
};
/** Start and finish gates: centre of the opening at floor level. */
export const ADVENTURE_GATES: ReadonlyArray<{ position: CourseVec; width: number }> = [
  { position: [0, 0, -4.4], width: 5 },
  { position: [0, SUMMIT_TOP, -181.8], width: 6 },
];

/** Checkpoints in route order; reaching one completes its objective (and any before it). */
export const ADVENTURE_CHECKPOINTS: ReadonlyArray<{ id: string; position: CourseVec; objective?: string }> = [
  { id: "sky-garden-landing", position: [-6, 1.5, -26.5], objective: "reach-landing" },
  { id: "sky-garden-perch", position: [0, BRIDGE_TOP, -62.5] },
  { id: "sky-garden-lookout", position: [0, LOOKOUT_TOP, -99.5], objective: "reach-lookout" },
  { id: "sky-garden-dock", position: [0, WORKS_TOP, -134.8] },
  { id: "sky-garden-tower", position: [-2.6, TOWER_TOP, -152.4], objective: "climb-tower" },
];

export const ADVENTURE_OBJECTIVES: ReadonlyArray<{ id: string; text: string }> = [
  { id: "reach-landing", text: "Hop the stones to the first flag" },
  { id: "reach-lookout", text: "Cross the garden and climb to the lookout" },
  { id: "climb-tower", text: "Ride the works and climb the tower" },
  { id: "activate-beacon", text: "Bounce to the summit and light the beacon" },
];

export const ADVENTURE_SIGNS: ReadonlyArray<{ text: string; position: CourseVec; width: number }> = [
  { text: "Sky Garden Run\nHop the stones to begin", position: [0, 3.6, -4.6], width: 9 },
  { text: "Push the crate to the wall\nF grab • jump, then jump again", position: [12, 4.6, -27], width: 9.6 },
  {
    text: "Grab the rope and swing\nF grab • Space let go",
    position: [8.4, ADVENTURE_LEDGE_TOP + 2.6, -39],
    width: 8.4,
  },
  { text: "Low bridge ahead\nC to crouch", position: [3.4, WORKS_TOP + 3.3, -119], width: 7 },
  { text: "Climb the ladder\nthen bounce pad to pad", position: [-3.2, TOWER_DECK_TOP + 3.2, -150], width: 7.6 },
  { text: "Summit\nHold F to light the beacon", position: [-6.2, SUMMIT_TOP + 3.2, -190.5], width: 7.6 },
];

/** Spike strips across the bridge: [centre, size]. */
export const ADVENTURE_SPIKES: ReadonlyArray<{ position: CourseVec; size: CourseVec; color: number }> = [
  { position: [0, BRIDGE_TOP, -68.5], size: [3, 1.2, 1.3], color: 0x00d8ff },
  { position: [0, BRIDGE_TOP, -73], size: [3, 1.2, 1.3], color: 0xff59c7 },
  { position: [0, BRIDGE_TOP, -77.5], size: [3, 1.2, 1.3], color: 0xff7a38 },
];

const COIN_LIFT = 1.15;
const above = ([x, y, z]: CourseVec, extra = 0): CourseVec => [x, y + COIN_LIFT + extra, z];
const platformTop = (name: string): CourseVec => {
  const platform = ADVENTURE_PLATFORMS.find((entry) => entry.name === name);
  if (!platform) throw new Error(`Unknown adventure platform: ${name}`);
  return platform.top;
};

/** Coins trace the route: they are the breadcrumb trail as much as the reward. */
export const ADVENTURE_COINS: readonly CourseVec[] = [
  above([0, 0, -2]),
  above([0, 0, -4.2]),
  ...["Stone1", "Stone2", "Stone3", "Stone4"].map((name) => above(platformTop(name), 0.2)),
  above([-6, 1.5, -24]),
  above([2.5, 1.5, -26], 0.3),
  above([12, 1.5, -27]),
  above([12, 1.5, -34]),
  above([12, ADVENTURE_LEDGE_TOP, -38.5]),
  [12, ADVENTURE_LEDGE_TOP + 0.4, -44.6],
  [12, ADVENTURE_LEDGE_TOP - 0.6, -46.6],
  above([-12, ADVENTURE_GARDEN_TOP, -53]),
  above([-9.5, ADVENTURE_GARDEN_TOP, -50.5]),
  above([0, ADVENTURE_GARDEN_TOP, -54.5]),
  // Over the bounce mushroom's cap.
  above([6, ADVENTURE_GARDEN_TOP, -50.5], 2.25),
  above([12, ADVENTURE_GARDEN_TOP, -53]),
  [0, ADVENTURE_GARDEN_TOP + 3, -57.6],
  [0, ADVENTURE_GARDEN_TOP + 5, -58.8],
  ...ADVENTURE_SPIKES.map((spike) => above(spike.position, 0.75)),
  ...["Lift1", "Lift2", "Lift3"].map((name) => above(platformTop(name), 0.3)),
  above([-2.4, LOOKOUT_TOP, -99.5]),
  above([2.4, LOOKOUT_TOP, -99.5]),
  // A line to chase down the ramp.
  ...[0, 1, 2, 3, 4, 5, 6].map((i): CourseVec => {
    const t = (i + 0.5) / 7;
    const { from, to } = ADVENTURE_RAMP;
    return [0, from[1] + (to[1] - from[1]) * t + COIN_LIFT, from[2] + (to[2] - from[2]) * t];
  }),
  // Low enough to collect while crouched through the tunnel.
  ...[-121.4, -123.2, -125, -126.8, -128.6].map((z): CourseVec => [0, WORKS_TOP + 0.6, z]),
  // Past the dock's flag, over the hop onto the lift, above the top of its ride, and over the hop off.
  above([0, WORKS_TOP, -136.9]),
  above([0, WORKS_TOP, -138.8], 0.5),
  above([0, TOWER_DECK_TOP, -141.5], 0.6),
  above([0, TOWER_DECK_TOP, -143.8], 0.4),
  above([-2.4, TOWER_DECK_TOP, -146.4]),
  above([2.4, TOWER_DECK_TOP, -146.4]),
  ...[9.6, 11, 12.4].map((y): CourseVec => [0, y, -149.5]),
  above([2.6, TOWER_TOP, -152.4]),
  // Arcs over the bounce chain.
  [1.2, 16.4, -162],
  [2.4, 17.6, -165],
  [1.2, 18, -170.5],
  [-1.2, 18.6, -172.6],
  [-2.4, 19.6, -178.4],
  [-1.2, 20.2, -180.6],
  ...[0, 1, 2, 3, 4, 5].map((i): CourseVec => {
    const angle = (i / 6) * Math.PI * 2;
    return [Math.sin(angle) * 3.4, SUMMIT_TOP + COIN_LIFT, -186.5 + Math.cos(angle) * 3.4];
  }),
];

export type SceneryKind = "tree" | "pine" | "bush" | "flowers";

/** Planting along the route: [kind, position, size]. Trees and pines get a trunk collider. */
export const ADVENTURE_SCENERY: ReadonlyArray<readonly [SceneryKind, CourseVec, number]> = [
  ["tree", [-3.8, 0, -3.2], 3.4],
  ["pine", [3.9, 0, 3], 3],
  ["bush", [-4, 0, 3.6], 1.3],
  ["flowers", [3, 0, -1.6], 1.6],
  ["flowers", [-2.8, 0, 2.2], 1.4],
  ["tree", [-8.2, 1.5, -27.8], 2.8],
  ["flowers", [-4.4, 1.5, -24.2], 1],
  ["pine", [8.7, 1.5, -26], 2.8],
  ["bush", [15.3, 1.5, -26.2], 1.2],
  ["flowers", [15, 1.5, -34.5], 0.9],
  ["tree", [-19.2, ADVENTURE_GARDEN_TOP, -47.6], 3.6],
  ["pine", [19.2, ADVENTURE_GARDEN_TOP, -47.6], 3.4],
  ["tree", [19, ADVENTURE_GARDEN_TOP, -58.4], 3.2],
  ["pine", [-19, ADVENTURE_GARDEN_TOP, -58.4], 3],
  ["flowers", [-13, ADVENTURE_GARDEN_TOP, -49], 1.8],
  ["flowers", [-4, ADVENTURE_GARDEN_TOP, -57.5], 1.5],
  ["flowers", [8, ADVENTURE_GARDEN_TOP, -48.4], 1.7],
  ["flowers", [15, ADVENTURE_GARDEN_TOP, -56.6], 1.6],
  ["bush", [-9, ADVENTURE_GARDEN_TOP, -58.6], 1.4],
  ["bush", [10.5, ADVENTURE_GARDEN_TOP, -58.6], 1.2],
  ["tree", [-25.9, 1.3, -54], 2.6],
  ["flowers", [-24.4, 1.3, -52.2], 0.9],
  ["pine", [-3.7, LOOKOUT_TOP, -102.9], 2.8],
  ["tree", [3.7, LOOKOUT_TOP, -102.9], 3],
  ["flowers", [-3, LOOKOUT_TOP, -97], 1.2],
  ["flowers", [3.2, LOOKOUT_TOP, -96.8], 1],
  ["bush", [2.2, WORKS_TOP, -136.8], 1.1],
  ["flowers", [-2, WORKS_TOP, -136], 0.9],
  ["flowers", [-3, TOWER_DECK_TOP, -145.6], 0.9],
  ["flowers", [3.1, TOWER_DECK_TOP, -145.4], 0.9],
  ["tree", [-4.5, SUMMIT_TOP, -190.9], 3.6],
  ["pine", [4.5, SUMMIT_TOP, -190.9], 3.4],
  ["bush", [4.6, SUMMIT_TOP, -183], 1.3],
  ["flowers", [-3.6, SUMMIT_TOP, -184], 1.5],
  ["flowers", [3, SUMMIT_TOP, -189], 1.3],
];

/** Hot-air balloons drifting beside the route: [position, colour]. */
export const ADVENTURE_BALLOONS: ReadonlyArray<readonly [CourseVec, AdventureColor]> = [
  [[-22, 6, -18], "coral"],
  [[25, 10, -76], "sunny"],
  [[-27, 12, -122], "teal"],
  [[23, 18, -162], "lilac"],
  [[-17, 22, -204], "mint"],
];

/** Big coins (worth five) tucked away off the route: behind the start, on the nook, on the tunnel roof. */
export const ADVENTURE_BIG_COINS: readonly CourseVec[] = [
  // Over the bush in the corner behind the start: the hero drops in at z 2.5, and a coin within
  // the magnet's reach of that column is collected before the player ever sees it.
  [-4, COIN_LIFT + 1.1, 3.8],
  above([-24, ADVENTURE_SECRET_ISLAND.top[1], -54.2]),
  [0, WORKS_TOP + 1.36 + COIN_LIFT, -125],
];
export const ADVENTURE_BIG_COIN_VALUE = 5;

/** Turn a course-local point into a world position, given the course's world Z origin. */
export function adventureToWorld(local: CourseVec, originZ: number): { x: number; y: number; z: number } {
  return { x: local[0], y: ADVENTURE_GROUND_Y + local[1], z: originZ + local[2] };
}

/** Horizontal gap between the nearest edges of two platforms (0 if they overlap in plan). */
export function platformGap(a: AdventurePlatform, b: AdventurePlatform): number {
  const reachA = a.ride?.axis === "x" ? a.ride.amplitude : 0;
  const reachB = b.ride?.axis === "x" ? b.ride.amplitude : 0;
  const dx = Math.max(0, Math.abs(a.top[0] - b.top[0]) - (a.size[0] + b.size[0]) / 2 - reachA - reachB);
  const dz = Math.max(0, Math.abs(a.top[2] - b.top[2]) - (a.size[2] + b.size[2]) / 2);
  return Math.hypot(dx, dz);
}
