import {
  ADVENTURE_GARDEN_TOP,
  ADVENTURE_PLATFORMS,
  ADVENTURE_SCENERY,
  adventureToWorld,
  type CourseVec,
} from "@level/AdventureLayout";
import {
  getShowcaseStationZ,
  SHOWCASE_COURSE_KEY,
  SHOWCASE_ENTRANCE_START_Z,
  SHOWCASE_STATION_ORDER,
  type ShowcaseStationKey,
} from "@level/ShowcaseLayout";
import { TOY_PALETTE } from "@level/style/toyStyle";
import * as THREE from "three";

/**
 * Where the ambient life goes. Spots are given in plan; the system drops each one onto whatever
 * ground is under it and leaves out any that turn out to be blocked, so this file only has to
 * say roughly where, not how high.
 */

export interface AmbientSpot {
  readonly x: number;
  readonly z: number;
  /** About how high the ground is here (world space). */
  readonly y: number;
}

export interface AmbientPlan {
  readonly peepers: AmbientSpot[];
  readonly flocks: AmbientSpot[];
  readonly blinkToys: AmbientSpot[];
  /** Each monkey hangs in a lollipop tree of this height, rooted here. */
  readonly monkeys: Array<{ position: THREE.Vector3; treeHeight: number }>;
}

/** Box and trim colours the jack-in-the-boxes cycle through. */
export const PEEPER_COLORS: ReadonlyArray<readonly [number, number]> = [
  [TOY_PALETTE.coral, TOY_PALETTE.sunny],
  [TOY_PALETTE.sky, TOY_PALETTE.bubblegum],
  [TOY_PALETTE.grape, TOY_PALETTE.lemon],
  [TOY_PALETTE.mint, TOY_PALETTE.coral],
];

/** The trees a monkey lives in, by the course z they stand at. */
const MONKEY_TREES = new Set([-3.2, -47.6, -102.9]);
/** A single bay loaded on its own keeps the life within this far of it. */
const BAY_REACH = 24;

function planShowcase(): AmbientPlan {
  const plan: AmbientPlan = { peepers: [], flocks: [], blinkToys: [], monkeys: [] };
  const spot = (x: number, z: number): AmbientSpot => ({ x, z, y: 0 });
  // A welcome party at the entrance.
  plan.peepers.push(spot(-5, SHOWCASE_ENTRANCE_START_Z - 3), spot(5.5, SHOWCASE_ENTRANCE_START_Z - 1.5));
  plan.blinkToys.push(spot(9, SHOWCASE_ENTRANCE_START_Z - 4));
  // Then the open floor between each pair of bays.
  for (let i = 0; i + 1 < SHOWCASE_STATION_ORDER.length; i++) {
    const middle =
      (getShowcaseStationZ(SHOWCASE_STATION_ORDER[i]) + getShowcaseStationZ(SHOWCASE_STATION_ORDER[i + 1])) / 2;
    const side = i % 2 ? 1 : -1;
    plan.peepers.push(spot(side * 9.5, middle));
    if (i % 2 === 0) plan.flocks.push(spot(-side * 4.5, middle - 1));
    else plan.peepers.push(spot(-side * 14, middle + 2));
    if (i === 6) plan.blinkToys.push(spot(-side * 8, middle + 2.5));
  }
  return plan;
}

function planCourse(): AmbientPlan {
  const originZ = getShowcaseStationZ(SHOWCASE_COURSE_KEY);
  const world = (local: CourseVec): AmbientSpot => adventureToWorld(local, originZ);
  const top = (name: string): number => ADVENTURE_PLATFORMS.find((entry) => entry.name === name)?.top[1] ?? 0;
  const dock = top("Dock");
  return {
    peepers: [
      world([2.4, 0, -5.4]),
      world([-15, ADVENTURE_GARDEN_TOP, -55.8]),
      world([15.6, ADVENTURE_GARDEN_TOP, -51.4]),
      world([-2.3, dock, -133]),
      world([3, top("TowerDeck"), -148.6]),
    ],
    flocks: [world([-2.4, 0, 1.6]), world([3.5, ADVENTURE_GARDEN_TOP, -52.5]), world([-12, ADVENTURE_GARDEN_TOP, -50])],
    blinkToys: [world([2.4, dock, -132.6])],
    monkeys: ADVENTURE_SCENERY.filter(([kind, position]) => kind === "tree" && MONKEY_TREES.has(position[2])).map(
      ([, position, height]) => {
        const at = world(position);
        return { position: new THREE.Vector3(at.x, at.y, at.z), treeHeight: height };
      },
    ),
  };
}

/** The plan for the whole showcase (`null`), the course, or one bay loaded on its own. */
export function planAmbientLife(station: ShowcaseStationKey | null): AmbientPlan {
  if (station === SHOWCASE_COURSE_KEY) return planCourse();
  const plan = planShowcase();
  if (station === null) return plan;
  const stationZ = getShowcaseStationZ(station);
  const near = (spot: AmbientSpot) => Math.abs(spot.z - stationZ) <= BAY_REACH;
  return {
    peepers: plan.peepers.filter(near),
    flocks: plan.flocks.filter(near),
    blinkToys: plan.blinkToys.filter(near),
    monkeys: [],
  };
}
