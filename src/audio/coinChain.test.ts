import { describe, expect, it } from "vitest";
import { advanceCoinChain, COIN_CHAIN_MAX_STEP, coinChainPitchRatio } from "./coinChain";

describe("coin chain", () => {
  it("climbs while coins keep coming and resets after a pause", () => {
    let state = { step: 0, lastTime: Number.NEGATIVE_INFINITY };
    state = advanceCoinChain(state, 0);
    expect(state.step).toBe(0);
    state = advanceCoinChain(state, 400);
    state = advanceCoinChain(state, 800);
    expect(state.step).toBe(2);
    state = advanceCoinChain(state, 3000);
    expect(state.step).toBe(0);
  });

  it("caps the climb", () => {
    let state = { step: 0, lastTime: 0 };
    for (let i = 1; i < 30; i++) state = advanceCoinChain(state, i * 100);
    expect(state.step).toBe(COIN_CHAIN_MAX_STEP);
  });

  it("raises pitch by whole tones", () => {
    expect(coinChainPitchRatio(0)).toBe(1);
    expect(coinChainPitchRatio(6)).toBeCloseTo(2, 6);
  });
});
