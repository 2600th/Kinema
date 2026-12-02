import { describe, expect, it } from "vitest";
import {
  easeInCubic,
  easeInOutCubic,
  easeInOutSine,
  easeOutBack,
  easeOutBounce,
  easeOutCubic,
  easeOutElastic,
  pulse,
  segment,
} from "./easing";

const CURVES = { easeInCubic, easeInOutCubic, easeInOutSine, easeOutBack, easeOutBounce, easeOutCubic, easeOutElastic };

describe("easing curves", () => {
  it("start at 0 and end at 1", () => {
    for (const [name, curve] of Object.entries(CURVES)) {
      expect(curve(0), name).toBeCloseTo(0, 6);
      expect(curve(1), name).toBeCloseTo(1, 6);
    }
  });

  it("never run backwards on the plain curves", () => {
    for (const curve of [easeInCubic, easeInOutCubic, easeInOutSine, easeOutCubic]) {
      let previous = 0;
      for (let i = 1; i <= 50; i++) {
        const value = curve(i / 50);
        expect(value).toBeGreaterThanOrEqual(previous);
        previous = value;
      }
    }
  });

  it("overshoot where they are meant to", () => {
    const peak = (curve: (t: number) => number) => Math.max(...Array.from({ length: 101 }, (_, i) => curve(i / 100)));
    expect(peak(easeOutBack)).toBeGreaterThan(1.05);
    expect(peak(easeOutElastic)).toBeGreaterThan(1.1);
    expect(peak(easeOutBounce)).toBeLessThanOrEqual(1);
  });

  it("segment maps a time window onto 0..1", () => {
    expect(segment(0.1, 0.2, 0.4)).toBe(0);
    expect(segment(0.4, 0.2, 0.4)).toBeCloseTo(0.5);
    expect(segment(0.9, 0.2, 0.4)).toBe(1);
  });

  it("pulse rises to 1 at its peak and returns to 0", () => {
    expect(pulse(0)).toBe(0);
    expect(pulse(0.3)).toBeCloseTo(1);
    expect(pulse(1)).toBe(0);
    expect(pulse(0.65)).toBeGreaterThan(0);
  });
});
