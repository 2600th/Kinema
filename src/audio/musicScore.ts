/**
 * "Toybox Stroll": the in-game theme as plain data. 8 bars in C major on an eighth-note grid
 * (8 slots per bar), played with swing. Each layer is optional so the music engine can fade
 * layers in with gameplay intensity: pad (calm) -> bass -> melody -> drums (busy).
 *
 * Progression: C | Am | Dm | G | F | G | Em | Am (walking back to C).
 */
export const SCORE_BPM = 112;
export const SCORE_SWING = 0.22;
export const SLOTS_PER_BAR = 8;

/** One chord per bar, voiced around middle C. */
export const PAD_CHORDS: readonly (readonly string[])[] = [
  ["C4", "E4", "G4"],
  ["A3", "C4", "E4"],
  ["D4", "F4", "A4"],
  ["B3", "D4", "G4"],
  ["A3", "C4", "F4"],
  ["B3", "D4", "G4"],
  ["B3", "E4", "G4"],
  ["A3", "C4", "E4"],
];

/** Four quarter notes per bar: oom-pah with a walk back to C in the last bar. */
export const BASS_LINE: readonly (readonly string[])[] = [
  ["C2", "G2", "E2", "G2"],
  ["A1", "E2", "C2", "E2"],
  ["D2", "A2", "F2", "A2"],
  ["G1", "D2", "B1", "D2"],
  ["F1", "C2", "A1", "C2"],
  ["G1", "D2", "G2", "F2"],
  ["E2", "B1", "G2", "B1"],
  ["A1", "E2", "G1", "B1"],
];

/** Glockenspiel melody, eighth notes; null is a rest. */
export const MELODY: readonly (readonly (string | null)[])[] = [
  ["E5", null, "G5", null, "C6", null, "G5", "E5"],
  ["A5", null, null, "G5", "E5", null, "C5", null],
  ["D5", null, "F5", null, "A5", null, "F5", "D5"],
  ["B4", null, "D5", null, "G5", null, null, null],
  ["A5", null, "C6", null, "A5", "G5", "F5", null],
  ["G5", null, "B5", null, "D6", null, "B5", null],
  ["E5", "G5", null, "E5", "B5", null, "G5", null],
  ["A5", null, "G5", null, "E5", null, "D5", null],
];

/** Drum hits per eighth-note slot (same every bar). */
export const DRUMS = {
  kick: [1, 0, 0, 0, 1, 0, 0, 1],
  snare: [0, 0, 1, 0, 0, 0, 1, 0],
  hat: [1, 1, 1, 1, 1, 1, 1, 1],
} as const;

export interface ScoreStep {
  bar: number;
  slot: number;
  pad: readonly string[] | null;
  bass: string | null;
  melody: string | null;
  kick: boolean;
  snare: boolean;
  hat: boolean;
  /** Off-beat eighths are played softer. */
  accent: boolean;
}

export interface LayerLevels {
  pad: number;
  bass: number;
  melody: number;
  drums: number;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/** Layer gains for a 0..1 intensity: standing still is just the pad, a stroll adds the tune, action adds drums. */
export function musicLayerLevels(intensity: number): LayerLevels {
  return {
    pad: 1,
    bass: smoothstep(0.04, 0.18, intensity),
    melody: smoothstep(0.14, 0.32, intensity),
    drums: smoothstep(0.42, 0.6, intensity),
  };
}

/** Intensity rises quickly and settles slowly, so a short pause does not drop layers mid-phrase. */
export function smoothIntensity(current: number, target: number, dt: number): number {
  const rate = target > current ? 2.5 : 0.2;
  const step = rate * Math.max(0, dt);
  return target > current ? Math.min(target, current + step) : Math.max(target, current - step);
}

/** Resolve what plays on a given eighth-note step (wraps every 8 bars). */
export function scoreStep(step: number): ScoreStep {
  const total = PAD_CHORDS.length * SLOTS_PER_BAR;
  const wrapped = ((step % total) + total) % total;
  const bar = Math.floor(wrapped / SLOTS_PER_BAR);
  const slot = wrapped % SLOTS_PER_BAR;
  return {
    bar,
    slot,
    pad: slot === 0 ? PAD_CHORDS[bar] : null,
    bass: slot % 2 === 0 ? BASS_LINE[bar][slot / 2] : null,
    melody: MELODY[bar][slot],
    kick: DRUMS.kick[slot] === 1,
    snare: DRUMS.snare[slot] === 1,
    hat: DRUMS.hat[slot] === 1,
    accent: slot % 2 === 0,
  };
}
