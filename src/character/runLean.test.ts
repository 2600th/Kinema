import { describe, expect, it } from "vitest";
import { computeRunLean, RUN_LEAN_MAX } from "./runLean";

describe("computeRunLean", () => {
  it("stays upright running straight or standing still", () => {
    expect(computeRunLean(6, 0)).toBeCloseTo(0, 10);
    expect(computeRunLean(0, 3)).toBeCloseTo(0, 10);
  });

  it("leans into the turn, more for faster or tighter turns", () => {
    const gentle = computeRunLean(4, 1);
    const tight = computeRunLean(4, 2);
    expect(gentle).toBeLessThan(0);
    expect(tight).toBeLessThan(gentle);
    expect(computeRunLean(4, -1)).toBeCloseTo(-gentle, 10);
  });

  it("caps the bank so a flick turn never tips the hero over", () => {
    expect(computeRunLean(9, 30)).toBe(-RUN_LEAN_MAX);
    expect(computeRunLean(9, -30)).toBe(RUN_LEAN_MAX);
  });
});
