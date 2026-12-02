/**
 * Sky Garden Run: a designed course that strings the package's mechanics into one level with
 * a beginning, a build-up and a finale.
 *
 *   hop the stepping stones -> ride the ferry -> push a crate to climb the ledge ->
 *   swing over the gap -> cross the creature garden -> bounce up to the bridge ->
 *   thread the spikes -> climb the lifts to the summit beacon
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
}

/** How the hero gets from one platform of the route to the next. */
export type AdventureLink = "jump" | "ride" | "crate" | "rope" | "walk" | "bounce";

const island = (name: string, size: CourseVec, top: CourseVec, color: AdventureColor): AdventurePlatform => ({
  name,
  size,
  top,
  color,
});

export const ADVENTURE_LEDGE_TOP = 4.7;
export const ADVENTURE_GARDEN_TOP = 1;
const BRIDGE_TOP = 4.6;
const SUMMIT_TOP = 7.2;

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
  island("Summit", [9, 1.2, 9], [0, SUMMIT_TOP, -99.5], "lime"),
];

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
  { platform: "Summit", link: "jump" },
];

/** The crate that makes the ledge climbable: a single jump onto it, a double jump off it. */
export const ADVENTURE_CRATE = { size: 1.3, position: [12, 1.5 + 0.65, -30] as CourseVec };
/** Rope hung just past the ledge; swing out and let go over the garden. */
export const ADVENTURE_ROPE_ANCHOR: CourseVec = [12, ADVENTURE_LEDGE_TOP + 6.2, -40.9];
/** Centre of the creature garden's navmesh platform. */
export const ADVENTURE_GARDEN_CENTER: CourseVec = [0, ADVENTURE_GARDEN_TOP, -53];
export const ADVENTURE_TRAMPOLINE: CourseVec = [0, ADVENTURE_GARDEN_TOP, -57.4];
export const ADVENTURE_BEACON: CourseVec = [0, SUMMIT_TOP, -100.5];

export const ADVENTURE_CHECKPOINTS: ReadonlyArray<{ id: string; position: CourseVec }> = [
  { id: "sky-garden-landing", position: [-6, 1.5, -26.5] },
  { id: "sky-garden-perch", position: [0, BRIDGE_TOP, -62.5] },
];

export const ADVENTURE_SIGNS: ReadonlyArray<{ text: string; position: CourseVec; width: number }> = [
  { text: "Sky Garden Run\nHop the stones to begin", position: [0, 3.6, -4.6], width: 9 },
  { text: "Push the crate to the wall\nF grab • jump, then jump again", position: [12, 4.6, -27], width: 9.6 },
  {
    text: "Grab the rope and swing\nF grab • Space let go",
    position: [8.4, ADVENTURE_LEDGE_TOP + 2.6, -39],
    width: 8.4,
  },
  { text: "Summit\nHold F to light the beacon", position: [0, SUMMIT_TOP + 3.4, -103], width: 8.4 },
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
  above([-6, ADVENTURE_GARDEN_TOP, -50.5]),
  above([0, ADVENTURE_GARDEN_TOP, -54.5]),
  above([6, ADVENTURE_GARDEN_TOP, -50.5]),
  above([12, ADVENTURE_GARDEN_TOP, -53]),
  [0, ADVENTURE_GARDEN_TOP + 3, -57.6],
  [0, ADVENTURE_GARDEN_TOP + 5, -58.8],
  ...ADVENTURE_SPIKES.map((spike) => above(spike.position, 0.75)),
  ...["Lift1", "Lift2", "Lift3"].map((name) => above(platformTop(name), 0.3)),
  ...[0, 1, 2, 3, 4, 5].map((i): CourseVec => {
    const angle = (i / 6) * Math.PI * 2;
    return [Math.sin(angle) * 3, SUMMIT_TOP + COIN_LIFT, -99.5 + Math.cos(angle) * 3];
  }),
];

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
