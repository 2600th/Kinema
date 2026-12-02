/**
 * Coin chain: coins collected in quick succession climb in pitch, like a running combo.
 * Pure helper so the timing rule is testable without Tone.js.
 */
export const COIN_CHAIN_WINDOW_MS = 900;
export const COIN_CHAIN_MAX_STEP = 7;
/** Semitones added per chain step (whole tones climb a major-ish scale). */
export const COIN_CHAIN_SEMITONES_PER_STEP = 2;

export interface CoinChainState {
  step: number;
  lastTime: number;
}

export function advanceCoinChain(state: CoinChainState, now: number): CoinChainState {
  const chained = now - state.lastTime <= COIN_CHAIN_WINDOW_MS;
  return { step: chained ? Math.min(state.step + 1, COIN_CHAIN_MAX_STEP) : 0, lastTime: now };
}

export function coinChainPitchRatio(step: number): number {
  return 2 ** ((step * COIN_CHAIN_SEMITONES_PER_STEP) / 12);
}
