import { describe, expect, it } from "vitest";
import { limbRung } from "./ladderClimb";

const FIRST_RUNG = 0.4;
const SPACING = 0.5;

describe("limbRung", () => {
  it("holds a rung while the body moves past it", () => {
    const a = limbRung(1.0, 0, FIRST_RUNG, SPACING);
    const b = limbRung(1.2, 0, FIRST_RUNG, SPACING);
    expect(a.height).toBeCloseTo(0.9, 6);
    expect(b.height).toBeCloseTo(0.9, 6);
    expect(a.swing).toBe(0);
    expect(b.swing).toBe(0);
  });

  it("only ever rests on a rung", () => {
    for (let reference = 0; reference < 4; reference += 0.013) {
      for (const phase of [0, 0.5]) {
        const { height, swing } = limbRung(reference, phase, FIRST_RUNG, SPACING);
        const rungs = (height - FIRST_RUNG) / SPACING;
        if (swing === 0) expect(rungs).toBeCloseTo(Math.round(rungs), 6);
      }
    }
  });

  it("rises without a jump as the hero climbs", () => {
    let last = limbRung(0, 0, FIRST_RUNG, SPACING).height;
    for (let reference = 0.01; reference < 3; reference += 0.01) {
      const { height } = limbRung(reference, 0, FIRST_RUNG, SPACING);
      expect(height).toBeGreaterThanOrEqual(last - 1e-9);
      expect(height - last).toBeLessThan(0.05);
      last = height;
    }
  });

  it("moves the two hands at different moments", () => {
    const right = limbRung(1.35, 0, FIRST_RUNG, SPACING);
    const left = limbRung(1.35, 0.5, FIRST_RUNG, SPACING);
    expect(right.swing > 0).not.toBe(left.swing > 0);
  });
});
