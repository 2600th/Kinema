import { describe, expect, it } from "vitest";
import { FOVPunch } from "./FOVPunch";

describe("FOVPunch", () => {
  it("kicks the field of view and settles back to zero", () => {
    const punch = new FOVPunch();
    punch.punch(3);
    let peak = 0;
    let offset = 0;
    for (let i = 0; i < 240; i++) {
      offset = punch.update(1 / 60);
      peak = Math.max(peak, Math.abs(offset));
    }
    expect(peak).toBeGreaterThan(1);
    expect(peak).toBeLessThan(12);
    expect(offset).toBe(0);
  });

  it("stays bounded and settles when frames are a quarter of a second long", () => {
    // A throttled or occluded window ticks a few times a second; the loop clamps each frame
    // to 0.25 s. A spring stepped once per such frame runs away and never comes back.
    const punch = new FOVPunch();
    punch.punch(3);
    let offset = 0;
    for (let i = 0; i < 40; i++) {
      offset = punch.update(0.25);
      expect(Math.abs(offset)).toBeLessThan(12);
    }
    expect(offset).toBe(0);
  });
});
