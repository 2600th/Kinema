import { describe, expect, it } from "vitest";
import { SquashStretch, volumePreservingScale } from "./SquashStretch";

function simulate(spring: SquashStretch, seconds: number, dt = 1 / 60): { min: number; max: number; last: number } {
  let min = 0;
  let max = 0;
  let last = 0;
  for (let t = 0; t < seconds; t += dt) {
    last = spring.update(dt);
    min = Math.min(min, last);
    max = Math.max(max, last);
  }
  return { min, max, last };
}

describe("SquashStretch", () => {
  it("stretches on a positive impulse, wobbles once, and settles back to neutral", () => {
    const spring = new SquashStretch();
    spring.impulse(3);
    const { min, max, last } = simulate(spring, 1.5);
    expect(max).toBeGreaterThan(0.08);
    expect(max).toBeLessThan(0.2);
    expect(min).toBeLessThan(0); // cartoon overshoot
    expect(last).toBe(0);
  });

  it("never exceeds the clamp for huge impulses", () => {
    const spring = new SquashStretch();
    spring.impulse(-500);
    const { min } = simulate(spring, 0.5);
    expect(min).toBeGreaterThanOrEqual(-0.3);
  });

  it("is stable across frame rates", () => {
    const at60 = new SquashStretch();
    const at20 = new SquashStretch();
    at60.impulse(3);
    at20.impulse(3);
    expect(simulate(at60, 0.1, 1 / 60).last).toBeCloseTo(simulate(at20, 0.1, 1 / 20).last, 1);
  });

  it("holds a sustained target", () => {
    const spring = new SquashStretch();
    spring.setTarget(0.08);
    expect(simulate(spring, 1).last).toBeCloseTo(0.08, 3);
  });
});

describe("volumePreservingScale", () => {
  it("keeps volume constant", () => {
    for (const stretch of [-0.25, -0.1, 0, 0.15]) {
      const { xz, y } = volumePreservingScale(stretch);
      expect(xz * xz * y).toBeCloseTo(1, 6);
    }
  });
});
