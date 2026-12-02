import { describe, expect, it } from "vitest";
import { stepSpring } from "./spring";

describe("stepSpring", () => {
  it("stays bounded and settles even on very long frames", () => {
    const state = { value: 0, velocity: -1.25 };
    let peak = 0;
    for (let i = 0; i < 40; i++) {
      stepSpring(state, 150, 22, 0.25);
      peak = Math.max(peak, Math.abs(state.value));
    }
    expect(peak).toBeLessThan(0.2);
    expect(Math.abs(state.value)).toBeLessThan(1e-3);
  });

  it("gives the same motion whether a second is taken in big or small frames", () => {
    const coarse = { value: 1, velocity: 0 };
    const fine = { value: 1, velocity: 0 };
    for (let i = 0; i < 10; i++) stepSpring(coarse, 60, 6, 0.1);
    for (let i = 0; i < 120; i++) stepSpring(fine, 60, 6, 1 / 120);
    expect(coarse.value).toBeCloseTo(fine.value, 2);
  });

  it("applies a constant external force", () => {
    const state = { value: 0, velocity: 0 };
    for (let i = 0; i < 600; i++) stepSpring(state, 50, 10, 1 / 60, 5);
    // Settles where the spring balances the force: k * x = F.
    expect(state.value).toBeCloseTo(0.1, 3);
  });
});
