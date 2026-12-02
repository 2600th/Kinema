import { describe, expect, it } from "vitest";
import { dropShadowLook } from "./DropShadow";

describe("dropShadowLook", () => {
  it("is full size and strength on the ground", () => {
    expect(dropShadowLook(0, 12, 0.4)).toEqual({ scale: 1, opacity: 0.4 });
  });

  it("shrinks and fades as height increases", () => {
    const low = dropShadowLook(1, 12, 0.4);
    const high = dropShadowLook(8, 12, 0.4);
    expect(high.scale).toBeLessThan(low.scale);
    expect(high.opacity).toBeLessThan(low.opacity);
    expect(high.opacity).toBeGreaterThan(0);
  });

  it("disappears beyond the max height", () => {
    expect(dropShadowLook(13, 12, 0.4).opacity).toBe(0);
  });
});
