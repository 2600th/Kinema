import { describe, expect, it } from "vitest";
import {
  autoRecenterYawStep,
  nearPlaneReach,
  pitchUnderRoof,
  restPitchStep,
  shortestAngle,
  VerticalFraming,
} from "./platformerFraming";

const DT = 1 / 60;

describe("VerticalFraming", () => {
  it("holds the ground anchor through an ordinary jump", () => {
    const framing = new VerticalFraming();
    framing.update(0, false, DT);
    let maxFramed = 0;
    // Simulated 1.2 m hop: rise and fall within the band.
    for (let i = 0; i <= 60; i++) {
      const t = i / 60;
      const y = 4.8 * t * (1 - t);
      maxFramed = Math.max(maxFramed, framing.update(y, i > 0 && i < 60, DT));
    }
    expect(maxFramed).toBeLessThan(0.01);
  });

  it("follows once the player rises above the allowance", () => {
    const framing = new VerticalFraming();
    framing.update(0, false, DT);
    let framed = 0;
    for (let i = 0; i < 120; i++) framed = framing.update(4, true, DT);
    expect(framed).toBeGreaterThan(2.3);
    expect(framed).toBeLessThanOrEqual(2.4 + 1e-6);
  });

  it("settles to a new ledge height after landing", () => {
    const framing = new VerticalFraming();
    framing.update(0, false, DT);
    let framed = 0;
    for (let i = 0; i < 180; i++) framed = framing.update(1.5, false, DT);
    expect(framed).toBeCloseTo(1.5, 2);
  });

  it("shifts its anchor with a teleport so framing carries on without a jump", () => {
    const framing = new VerticalFraming();
    framing.update(0, false, DT);
    for (let i = 0; i < 30; i++) framing.update(-2, true, DT);
    const before = framing.update(-2, true, DT);

    framing.shift(7.5);

    expect(framing.update(5.5, true, DT)).toBeCloseTo(before + 7.5, 1);
  });

  it("chases a long fall so the player stays in frame", () => {
    const framing = new VerticalFraming();
    framing.update(10, false, DT);
    let framed = 10;
    for (let i = 0; i < 120; i++) framed = framing.update(0, true, DT);
    expect(framed).toBeLessThan(1.4);
  });
});

describe("autoRecenterYawStep", () => {
  it("does nothing while the player is steering the camera", () => {
    expect(autoRecenterYawStep(0, 1, 6, 0.2, DT)).toBe(0);
  });

  it("drifts toward the behind yaw after the idle delay", () => {
    const step = autoRecenterYawStep(0, 1, 6, 3, DT);
    expect(step).toBeGreaterThan(0);
    expect(step).toBeLessThan(1);
  });

  it("ignores sideways or backward travel", () => {
    expect(autoRecenterYawStep(0, Math.PI / 2, 6, 3, DT)).toBe(0);
    expect(autoRecenterYawStep(0, Math.PI - 0.1, 6, 3, DT)).toBe(0);
  });

  it("wraps across the -PI/PI seam the short way", () => {
    expect(shortestAngle(3.0, -3.0)).toBeCloseTo(2 * Math.PI - 6, 5);
    expect(autoRecenterYawStep(-3.0, 3.0, 6, 3, DT)).toBeLessThan(0);
    expect(autoRecenterYawStep(3.0, -3.0, 6, 3, DT)).toBeGreaterThan(0);
  });
});

describe("restPitchStep", () => {
  it("leaves the tilt alone while the player is steering the camera or standing still", () => {
    expect(restPitchStep(-0.2, 0.3, 6, 0.2, DT)).toBe(0);
    expect(restPitchStep(-0.2, 0.3, 0, 5, DT)).toBe(0);
  });

  it("eases a low view back up to the resting tilt while the target moves", () => {
    let pitch = -0.2;
    for (let i = 0; i < 300; i++) pitch += restPitchStep(pitch, 0.3, 6, 3, DT);
    expect(pitch).toBeGreaterThan(0.27);
    expect(pitch).toBeLessThanOrEqual(0.3);
  });

  it("brings a steep top-down view back down without overshooting", () => {
    let pitch = 1.2;
    for (let i = 0; i < 400; i++) pitch += restPitchStep(pitch, 0.3, 6, 3, DT);
    expect(pitch).toBeLessThan(0.34);
    expect(pitch).toBeGreaterThanOrEqual(0.3);
  });
});

describe("nearPlaneReach", () => {
  it("is the distance to a corner of the near plane", () => {
    // 90 degree vertical view, square: half height and half width both equal the near distance.
    expect(nearPlaneReach(1, 90, 1)).toBeCloseTo(Math.sqrt(3), 6);
  });

  it("grows with a wider view and a wider screen", () => {
    const base = nearPlaneReach(0.1, 65, 16 / 9);
    expect(nearPlaneReach(0.1, 85, 16 / 9)).toBeGreaterThan(base);
    expect(nearPlaneReach(0.1, 65, 21 / 9)).toBeGreaterThan(base);
  });
});

describe("pitchUnderRoof", () => {
  it("keeps the camera under the roof with the clearance asked for", () => {
    const pivotY = 0.8;
    const roofY = 1.25;
    const distance = 2.8;
    const pitch = pitchUnderRoof(pivotY, roofY, distance, 0.3);
    expect(pivotY + Math.sin(pitch) * distance).toBeCloseTo(roofY - 0.3, 6);
  });

  it("leaves a high roof alone", () => {
    expect(pitchUnderRoof(1, 9, 3, 0.3)).toBeCloseTo(Math.PI / 2, 6);
  });

  it("looks up from below, but not far, when the pivot is too near the roof", () => {
    const pitch = pitchUnderRoof(1.2, 1.25, 2.8, 0.3);
    expect(pitch).toBeLessThan(0);
    expect(pitch).toBeGreaterThan(-0.4);
  });
});
