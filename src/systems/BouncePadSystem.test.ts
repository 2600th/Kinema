import { describe, expect, it } from "vitest";
import { isLandingOnPad } from "./BouncePadSystem";

describe("isLandingOnPad", () => {
  const pad = { center: { x: 0, z: 0 }, top: 2, radius: 1 };

  it("triggers when dropping onto the top", () => {
    expect(isLandingOnPad({ x: 0.3, y: 2.3, z: 0 }, -6, pad)).toBe(true);
  });

  it("ignores a hero rising past it or landing beside it", () => {
    expect(isLandingOnPad({ x: 0, y: 2.3, z: 0 }, 5, pad)).toBe(false);
    expect(isLandingOnPad({ x: 1.4, y: 2.3, z: 0 }, -6, pad)).toBe(false);
  });

  it("ignores a hero well above or below the top", () => {
    expect(isLandingOnPad({ x: 0, y: 3, z: 0 }, -6, pad)).toBe(false);
    expect(isLandingOnPad({ x: 0, y: 1, z: 0 }, -6, pad)).toBe(false);
  });
});
