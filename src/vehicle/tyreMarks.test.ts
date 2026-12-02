import { describe, expect, it } from "vitest";
import { isServiceBraking, resolveTyreMarkIntensity } from "./tyreMarks";

describe("isServiceBraking", () => {
  it("is braking when the throttle opposes the direction of travel", () => {
    expect(isServiceBraking(-1, 12)).toBe(true);
    expect(isServiceBraking(1, -6)).toBe(true);
  });

  it("is not braking when accelerating, coasting or reversing from rest", () => {
    expect(isServiceBraking(1, 12)).toBe(false);
    expect(isServiceBraking(0, 12)).toBe(false);
    expect(isServiceBraking(-1, 0.2)).toBe(false);
    expect(isServiceBraking(-1, -4)).toBe(false);
  });
});

describe("resolveTyreMarkIntensity", () => {
  it("leaves no mark while rolling cleanly", () => {
    expect(resolveTyreMarkIntensity(false, 0, false, false, 20)).toBe(0);
    expect(resolveTyreMarkIntensity(true, 0.1, false, false, 20)).toBe(0);
  });

  it("marks all four tyres under hard braking, darker the faster the car is going", () => {
    const slow = resolveTyreMarkIntensity(false, 0, true, false, 7);
    const fast = resolveTyreMarkIntensity(false, 0, true, false, 20);
    expect(slow).toBeGreaterThan(0.4);
    expect(fast).toBe(1);
    expect(fast).toBeGreaterThan(slow);
    expect(resolveTyreMarkIntensity(true, 0, true, false, 20)).toBe(1);
  });

  it("does not mark for braking at walking pace", () => {
    expect(resolveTyreMarkIntensity(false, 0, true, false, 3)).toBe(0);
  });

  it("marks only the rear tyres on the handbrake and in a drift", () => {
    expect(resolveTyreMarkIntensity(true, 0, false, true, 10)).toBeGreaterThan(0.5);
    expect(resolveTyreMarkIntensity(false, 0, false, true, 10)).toBe(0);
    expect(resolveTyreMarkIntensity(true, 0.8, false, false, 10)).toBeGreaterThan(0.5);
    expect(resolveTyreMarkIntensity(false, 0.8, false, false, 10)).toBe(0);
  });
});
