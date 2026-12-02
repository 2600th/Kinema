import { describe, expect, it } from "vitest";
import { detectVehicleImpact, VehicleLandingTracker } from "./vehicleImpact";

const v = (x: number, y: number, z: number) => ({ x, y, z });

describe("detectVehicleImpact", () => {
  it("ignores braking, steering and gravity within one step", () => {
    expect(detectVehicleImpact(v(0, 0, -20), v(0, -0.16, -19.7))).toBeNull();
    expect(detectVehicleImpact(v(0, 0, -20), v(0.4, 0, -19.9))).toBeNull();
  });

  it("reports a wall hit as a crash scaled by the speed lost", () => {
    const hit = detectVehicleImpact(v(0, 0, -23), v(0, 0, -1.2));
    expect(hit?.landing).toBe(false);
    expect(hit?.impactSpeed).toBeCloseTo(21.8, 5);
  });

  it("reports a fall stopped by the ground as a landing", () => {
    const hit = detectVehicleImpact(v(3, -6, 0), v(3, -0.4, 0));
    expect(hit?.landing).toBe(true);
    expect(hit?.impactSpeed).toBeCloseTo(5.6, 5);
  });

  it("never mistakes a jump from rest for a landing", () => {
    expect(detectVehicleImpact(v(0, -0.07, -8), v(0, 4.5, -8))).toBeNull();
  });
});

describe("VehicleLandingTracker", () => {
  const DT = 1 / 60;

  it("reports the fastest fall on touchdown after a jump", () => {
    const tracker = new VehicleLandingTracker();
    let landing: number | null = null;
    // Hop at 4.6 m/s under gravity, then touch down.
    for (let vy = 4.6; vy > -4.6; vy -= 9.81 * DT) landing ??= tracker.update(false, vy, DT);
    landing ??= tracker.update(true, -4.5, DT);
    expect(landing).toBeGreaterThan(4.4);
    expect(tracker.update(true, 0, DT)).toBeNull();
  });

  it("ignores a brief wheel lift over a bump", () => {
    const tracker = new VehicleLandingTracker();
    for (let i = 0; i < 6; i++) tracker.update(false, -3, DT);
    expect(tracker.update(true, -3, DT)).toBeNull();
  });
});
