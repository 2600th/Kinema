import { describe, expect, it } from "vitest";
import {
  ADVENTURE_BIG_COINS,
  ADVENTURE_CHECKPOINTS,
  ADVENTURE_COINS,
  ADVENTURE_CRATE,
  ADVENTURE_LADDER,
  ADVENTURE_LEDGE_TOP,
  ADVENTURE_OBJECTIVES,
  ADVENTURE_PLATFORMS,
  ADVENTURE_RAMP,
  ADVENTURE_ROUTE,
  ADVENTURE_TRAMPOLINES,
  ADVENTURE_TUNNEL,
  type AdventurePlatform,
  platformGap,
} from "./AdventureLayout";

/** Measured on the hero: a running jump carries about 5 m; jumps rise 2.0 m, double jumps 2.9 m. */
const MAX_JUMP_GAP = 3;
const SINGLE_JUMP_RISE = 2.0;
const DOUBLE_JUMP_RISE = 2.9;

function platform(name: string): AdventurePlatform {
  const found = ADVENTURE_PLATFORMS.find((entry) => entry.name === name);
  if (!found) throw new Error(`missing platform ${name}`);
  return found;
}

/** Lowest height the platform's top reaches (rides bob up and down). */
function lowestTop(entry: AdventurePlatform): number {
  return entry.top[1] - (entry.ride?.axis === "y" ? entry.ride.amplitude : 0);
}

function highestTop(entry: AdventurePlatform): number {
  return entry.top[1] + (entry.ride?.axis === "y" ? entry.ride.amplitude : 0);
}

describe("Sky Garden Run layout", () => {
  it("routes through every platform exactly once", () => {
    expect(ADVENTURE_ROUTE.map((step) => step.platform)).toEqual(ADVENTURE_PLATFORMS.map((entry) => entry.name));
  });

  it("keeps every jump and ride within the hero's reach", () => {
    for (let i = 1; i < ADVENTURE_ROUTE.length; i++) {
      const step = ADVENTURE_ROUTE[i];
      if (step.link !== "jump" && step.link !== "ride" && step.link !== "walk") continue;
      const from = platform(ADVENTURE_ROUTE[i - 1].platform);
      const to = platform(step.platform);
      const label = `${from.name} -> ${to.name}`;
      expect(platformGap(from, to), `${label} gap`).toBeLessThanOrEqual(step.link === "jump" ? MAX_JUMP_GAP : 0.05);
      // A platform that rides up and down is boarded at its lowest and left at its highest.
      const landing = to.ride?.axis === "y" ? lowestTop(to) : to.top[1];
      const takeoff = from.ride?.axis === "y" ? highestTop(from) : from.top[1];
      expect(landing - takeoff, `${label} rise`).toBeLessThanOrEqual(DOUBLE_JUMP_RISE - 0.3);
    }
  });

  it("makes the ledge need the crate: out of reach from the floor, in reach from the crate", () => {
    const floor = platform("Puzzle").top[1];
    const climb = ADVENTURE_LEDGE_TOP - floor;
    expect(climb).toBeGreaterThan(DOUBLE_JUMP_RISE + 0.3);
    expect(ADVENTURE_CRATE.size).toBeLessThan(SINGLE_JUMP_RISE - 0.2);
    expect(climb - ADVENTURE_CRATE.size).toBeLessThan(DOUBLE_JUMP_RISE - 0.3);
  });

  it("joins the ramp, the ladder and the bounce pads to the platforms they serve", () => {
    const { from, to } = ADVENTURE_RAMP;
    const lookout = platform("Lookout");
    const works = platform("Works");
    expect(from[1]).toBe(lookout.top[1]);
    expect(from[2]).toBeCloseTo(lookout.top[2] - lookout.size[2] / 2, 5);
    expect(to[1]).toBe(works.top[1]);
    expect(to[2]).toBeCloseTo(works.top[2] + works.size[2] / 2, 5);
    // Gentle enough to run down (and back up): under 25 degrees.
    expect(Math.atan2(from[1] - to[1], from[2] - to[2])).toBeLessThan((25 * Math.PI) / 180);

    // The tunnel sits wholly on the works deck.
    expect(Math.abs(ADVENTURE_TUNNEL[2] - works.top[2]) + 4.8).toBeLessThanOrEqual(works.size[2] / 2);

    const deck = platform("TowerDeck");
    const tower = platform("Tower");
    expect(ADVENTURE_LADDER.base[1]).toBe(deck.top[1]);
    expect(ADVENTURE_LADDER.base[1] + ADVENTURE_LADDER.height).toBe(tower.top[1]);
    // The ladder stands on the deck, against the tower's front face.
    expect(ADVENTURE_LADDER.base[2]).toBeGreaterThan(tower.top[2] + tower.size[2] / 2);
    expect(ADVENTURE_LADDER.base[2] - (tower.top[2] + tower.size[2] / 2)).toBeLessThan(0.4);

    // Every bounce pad after the garden's carries a trampoline, each within a bounce of the next stop.
    const chain = ["Pad1", "Pad2", "Pad3", "Summit"].map(platform);
    for (let i = 0; i < 3; i++) {
      expect(ADVENTURE_TRAMPOLINES).toContainEqual(chain[i].top);
      expect(platformGap(chain[i], chain[i + 1])).toBeLessThan(9);
      expect(chain[i + 1].top[1] - chain[i].top[1]).toBeLessThan(6);
    }
  });

  it("gives every objective a flag or the beacon, in route order", () => {
    const flagged = ADVENTURE_CHECKPOINTS.map((checkpoint) => checkpoint.objective).filter(Boolean);
    expect([...flagged, "activate-beacon"]).toEqual(ADVENTURE_OBJECTIVES.map((objective) => objective.id));
    const along = ADVENTURE_CHECKPOINTS.map((checkpoint) => checkpoint.position[2]);
    expect([...along].sort((a, b) => b - a)).toEqual(along);
    expect(ADVENTURE_BIG_COINS).toHaveLength(3);
  });

  it("floats every coin above something to stand on or along a swing, ramp or bounce", () => {
    for (const [x, y, z] of ADVENTURE_COINS) {
      const onRamp =
        z <= ADVENTURE_RAMP.from[2] && z >= ADVENTURE_RAMP.to[2] && Math.abs(x) <= ADVENTURE_RAMP.width / 2;
      if (onRamp) continue;
      const supported = ADVENTURE_PLATFORMS.some((entry) => {
        const reach = entry.ride?.axis === "x" ? entry.ride.amplitude : 0;
        const inX = Math.abs(x - entry.top[0]) <= entry.size[0] / 2 + reach + 3;
        const inZ = Math.abs(z - entry.top[2]) <= entry.size[2] / 2 + 3;
        return inX && inZ && y > lowestTop(entry) && y - entry.top[1] < 6;
      });
      expect(supported, `coin at ${x}, ${y}, ${z}`).toBe(true);
    }
  });

  it("keeps every coin clear of the platforms, through the whole of a lift's ride, and off the flags", () => {
    const coins = [
      ...ADVENTURE_COINS.map((position) => ({ position, radius: 0.42 })),
      ...ADVENTURE_BIG_COINS.map((position) => ({ position, radius: 0.42 * 1.8 })),
    ];
    for (const { position, radius } of coins) {
      const [x, y, z] = position;
      for (const entry of ADVENTURE_PLATFORMS) {
        const rideX = entry.ride?.axis === "x" ? entry.ride.amplitude : 0;
        const rideY = entry.ride?.axis === "y" ? entry.ride.amplitude : 0;
        const inside =
          Math.abs(x - entry.top[0]) < entry.size[0] / 2 + rideX + radius &&
          Math.abs(z - entry.top[2]) < entry.size[2] / 2 + radius &&
          y > entry.top[1] - entry.size[1] - rideY - radius &&
          y < entry.top[1] + rideY + radius;
        expect(inside, `coin at ${x}, ${y}, ${z} inside ${entry.name}`).toBe(false);
      }
      for (const flag of ADVENTURE_CHECKPOINTS) {
        const [fx, fy, fz] = flag.position;
        const onFlag = Math.hypot(x - fx, z - fz) < 1 + radius && y > fy && y - fy < 4;
        expect(onFlag, `coin at ${x}, ${y}, ${z} on the ${flag.id} flag`).toBe(false);
      }
    }
  });
});
