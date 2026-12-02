import { describe, expect, it } from "vitest";
import {
  ADVENTURE_COINS,
  ADVENTURE_CRATE,
  ADVENTURE_LEDGE_TOP,
  ADVENTURE_PLATFORMS,
  ADVENTURE_ROUTE,
  type AdventurePlatform,
  platformGap,
} from "./AdventureLayout";

/** Measured on the hero: a running jump clears about 4 m; jumps rise 1.7 m, double jumps 2.6 m. */
const MAX_JUMP_GAP = 3;
const SINGLE_JUMP_RISE = 1.7;
const DOUBLE_JUMP_RISE = 2.6;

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
      // Worst case: the lower platform at its lowest, the upper at its highest.
      expect(highestTop(to) - lowestTop(from), `${label} rise`).toBeLessThanOrEqual(DOUBLE_JUMP_RISE - 0.3);
    }
  });

  it("makes the ledge need the crate: out of reach from the floor, in reach from the crate", () => {
    const floor = platform("Puzzle").top[1];
    const climb = ADVENTURE_LEDGE_TOP - floor;
    expect(climb).toBeGreaterThan(DOUBLE_JUMP_RISE + 0.3);
    expect(ADVENTURE_CRATE.size).toBeLessThan(SINGLE_JUMP_RISE - 0.2);
    expect(climb - ADVENTURE_CRATE.size).toBeLessThan(DOUBLE_JUMP_RISE - 0.3);
  });

  it("floats every coin above something to stand on or along a swing or bounce", () => {
    for (const [x, y, z] of ADVENTURE_COINS) {
      const supported = ADVENTURE_PLATFORMS.some((entry) => {
        const reach = entry.ride?.axis === "x" ? entry.ride.amplitude : 0;
        const inX = Math.abs(x - entry.top[0]) <= entry.size[0] / 2 + reach + 3;
        const inZ = Math.abs(z - entry.top[2]) <= entry.size[2] / 2 + 3;
        return inX && inZ && y > lowestTop(entry) && y - entry.top[1] < 6;
      });
      expect(supported, `coin at ${x}, ${y}, ${z}`).toBe(true);
    }
  });
});
