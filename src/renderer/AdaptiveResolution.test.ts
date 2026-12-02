import { describe, expect, it } from "vitest";
import { AdaptiveResolution } from "./AdaptiveResolution";

/** Feed `seconds` worth of frames at `frameMs`, returning every scale change. */
function run(controller: AdaptiveResolution, frameMs: number | ((scale: number) => number), seconds: number): number[] {
  const changes: number[] = [];
  let elapsed = 0;
  while (elapsed < seconds * 1000) {
    const ms = typeof frameMs === "function" ? frameMs(controller.scale) : frameMs;
    const next = controller.update(ms);
    if (next !== null) changes.push(next);
    elapsed += ms;
  }
  return changes;
}

/** GPU-bound frame cost: proportional to pixel count (scale squared). */
const gpuBound = (fullScaleMs: number) => (scale: number) => Math.max(1000 / 60, fullScaleMs * scale * scale);

describe("AdaptiveResolution", () => {
  it("holds full scale while frames are on target", () => {
    const controller = new AdaptiveResolution();
    expect(run(controller, 1000 / 60, 10)).toEqual([]);
    expect(controller.scale).toBe(1);
  });

  it("steps down when a GPU-bound scene runs slow and settles where it holds 60 fps", () => {
    const controller = new AdaptiveResolution();
    run(controller, gpuBound(26), 6);
    expect(controller.scale).toBeLessThan(1);
    expect(controller.scale).toBeGreaterThanOrEqual(0.6);
    // 26 ms * s^2 <= 16.7 * 1.2 => s <= ~0.88
    expect(26 * controller.scale ** 2).toBeLessThanOrEqual((1000 / 60) * 1.2);
  });

  it("never goes below the minimum scale", () => {
    const controller = new AdaptiveResolution();
    run(controller, gpuBound(80), 20);
    expect(controller.scale).toBe(0.6);
  });

  it("undoes a step down that does not speed frames up (CPU-bound)", () => {
    const controller = new AdaptiveResolution();
    const changes = run(controller, 30, 3);
    expect(changes[0]).toBe(0.9);
    expect(changes[1]).toBe(1);
    expect(controller.scale).toBe(1);
  });

  it("ignores tab-switch gaps and one-off spikes such as shader compiles", () => {
    const controller = new AdaptiveResolution();
    for (let i = 0; i < 20; i++) controller.update(500);
    // One 200 ms spike per window would wreck an average, but not the median.
    const spiky = () => {
      let n = 0;
      return () => (++n % 25 === 0 ? 200 : 1000 / 60);
    };
    run(controller, spiky(), 10);
    expect(controller.scale).toBe(1);
  });

  it("still scales down a device that runs at 8 fps", () => {
    const controller = new AdaptiveResolution();
    run(controller, gpuBound(120), 10);
    expect(controller.scale).toBe(0.6);
  });

  it("recovers scale once load drops, backing off after failed probes", () => {
    const controller = new AdaptiveResolution();
    run(controller, gpuBound(40), 8);
    const low = controller.scale;
    expect(low).toBeLessThan(0.8);
    const changes = run(controller, 1000 / 60, 40);
    expect(changes.length).toBeGreaterThan(0);
    expect(controller.scale).toBe(1);
  });

  it("does not oscillate rapidly when the higher scale cannot hold", () => {
    const controller = new AdaptiveResolution();
    // GPU-bound, but the top of the range has an extra cost cliff (e.g. a render target tier).
    const cost = (s: number) => (s >= 0.95 ? 21 : 16 * (s / 0.9) ** 2);
    const changes = run(controller, cost, 60);
    const ups = changes.filter((_, i) => i > 0 && changes[i] > changes[i - 1]).length;
    // Failed probes double the wait (3, 6, 12, 24 s), so a minute sees only a handful.
    expect(ups).toBeLessThanOrEqual(6);
    expect(controller.scale).toBeLessThan(0.95);
  });
});
