import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { TyreMarkRibbon, type TyreMarkSample } from "./TyreMarkRibbon";

const sample = (wheel: number, x: number, z: number, intensity = 1): TyreMarkSample => ({
  wheel,
  position: new THREE.Vector3(x, 0, z),
  intensity,
});
const marks = (ribbon: TyreMarkRibbon) => ribbon.geometry.getAttribute("mark").array as Float32Array;
const positions = (ribbon: TyreMarkRibbon) => ribbon.geometry.getAttribute("position").array as Float32Array;

describe("TyreMarkRibbon", () => {
  it("lays one quad per step travelled, as wide as the tyre and just above the ground", () => {
    const ribbon = new TyreMarkRibbon(16, 0.1);
    for (let i = 0; i <= 4; i++) ribbon.lay([sample(0, 0, -i * 0.5)], 1, i);
    expect(ribbon.quadCount).toBe(4);
    const p = positions(ribbon);
    // First quad: trailing edge at z = 0, leading edge at z = -0.5, 0.2 m wide.
    expect(Math.abs(p[0] - p[3])).toBeCloseTo(0.2, 5);
    expect(p[2]).toBeCloseTo(0, 5);
    expect(p[8]).toBeCloseTo(-0.5, 5);
    expect(p[1]).toBeGreaterThan(0);
  });

  it("fades in over the first quad and joins the following quads edge to edge", () => {
    const ribbon = new TyreMarkRibbon(16);
    for (let i = 0; i <= 2; i++) ribbon.lay([sample(0, 0, -i * 0.5, 0.8)], 1, i);
    const m = marks(ribbon);
    expect(m[0]).toBe(0);
    expect(m[6]).toBeCloseTo(0.8, 5);
    expect(m[12]).toBeCloseTo(0.8, 5);
    const p = positions(ribbon);
    // Second quad's trailing edge is the first quad's leading edge.
    expect([p[12], p[13], p[14]]).toEqual([p[6], p[7], p[8]]);
  });

  it("ignores steps too short to matter", () => {
    const ribbon = new TyreMarkRibbon(16);
    ribbon.lay([sample(0, 0, 0)], 1, 0);
    ribbon.lay([sample(0, 0, -0.03)], 1, 0);
    expect(ribbon.quadCount).toBe(0);
  });

  it("tapers the end of a ribbon when its wheel stops skidding, and starts a new one later", () => {
    const ribbon = new TyreMarkRibbon(16);
    ribbon.lay([sample(0, 0, 0)], 1, 0);
    ribbon.lay([sample(0, 0, -0.5)], 1, 0);
    ribbon.lay([], 0, 0);
    const m = marks(ribbon);
    expect(m[6]).toBe(0);
    expect(m[9]).toBe(0);
    // Skidding again far away must not draw a quad across the gap.
    ribbon.lay([sample(0, 0, -1)], 1, 1);
    expect(ribbon.quadCount).toBe(1);
    ribbon.lay([sample(0, 0, -1.5)], 1, 1);
    expect(ribbon.quadCount).toBe(2);
    expect(positions(ribbon)[12 + 2]).toBeCloseTo(-1, 5);
  });

  it("keeps each wheel's ribbon separate", () => {
    const ribbon = new TyreMarkRibbon(16);
    ribbon.lay([sample(0, -1, 0), sample(1, 1, 0)], 2, 0);
    ribbon.lay([sample(0, -1, -0.5), sample(1, 1, -0.5)], 2, 0);
    expect(ribbon.quadCount).toBe(2);
    const p = positions(ribbon);
    expect(p[0]).toBeLessThan(0);
    expect(p[12]).toBeGreaterThan(0);
  });

  it("overwrites the oldest quads once the ring is full", () => {
    const ribbon = new TyreMarkRibbon(4);
    for (let i = 0; i <= 6; i++) ribbon.lay([sample(0, 0, -i * 0.5)], 1, i);
    expect(ribbon.quadCount).toBe(4);
    // Quads 4 and 5 wrapped onto slots 0 and 1: slot 0 now holds the step from z = -2 to -2.5.
    expect(positions(ribbon)[2]).toBeCloseTo(-2, 5);
    expect(marks(ribbon)[1]).toBe(5);
  });

  it("clears every mark", () => {
    const ribbon = new TyreMarkRibbon(4);
    for (let i = 0; i <= 2; i++) ribbon.lay([sample(0, 0, -i * 0.5)], 1, i);
    ribbon.clear();
    expect(ribbon.quadCount).toBe(0);
    expect(positions(ribbon).every((value) => value === 0)).toBe(true);
  });
});
