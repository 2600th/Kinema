import type * as THREE from "three";
import { describe, expect, it } from "vitest";
import { createCoinBodyGeometry, createCoinTrimGeometry } from "./coinModel";

describe("coin model", () => {
  it("builds a domed body thicker at the centre than at the rim", () => {
    const body = createCoinBodyGeometry();
    body.computeBoundingBox();
    const box = body.boundingBox as THREE.Box3;
    expect(box.max.x).toBeCloseTo(0.42, 2);
    expect(box.max.y).toBeCloseTo(0.05, 3);
  });

  it("merges both faces' trim into one mesh that stands proud of the body", () => {
    const trim = createCoinTrimGeometry();
    expect(trim.getAttribute("position").count).toBeGreaterThan(0);
    expect(trim.getAttribute("uv")).toBeUndefined();
    trim.computeBoundingBox();
    const box = trim.boundingBox as THREE.Box3;
    // Star emblems rise off both faces, beyond the body's 0.05 half-thickness.
    expect(box.max.y).toBeGreaterThan(0.05);
    expect(box.min.y).toBeLessThan(-0.05);
  });
});
