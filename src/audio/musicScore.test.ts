import { describe, expect, it } from "vitest";
import {
  BASS_LINE,
  MELODY,
  musicLayerLevels,
  PAD_CHORDS,
  SLOTS_PER_BAR,
  scoreStep,
  smoothIntensity,
} from "./musicScore";

const C_MAJOR = new Set(["C", "D", "E", "F", "G", "A", "B"]);
const pitchClass = (note: string) => note.replace(/\d+$/, "");

describe("music score", () => {
  it("has 8 complete bars in every layer", () => {
    expect(PAD_CHORDS).toHaveLength(8);
    expect(BASS_LINE.every((bar) => bar.length === 4)).toBe(true);
    expect(MELODY.every((bar) => bar.length === SLOTS_PER_BAR)).toBe(true);
  });

  it("stays in C major", () => {
    const notes = [...PAD_CHORDS.flat(), ...BASS_LINE.flat(), ...MELODY.flat().filter((n): n is string => !!n)];
    for (const note of notes) expect(C_MAJOR.has(pitchClass(note))).toBe(true);
  });

  it("plays the chord on each downbeat and bass on each quarter", () => {
    const downbeat = scoreStep(0);
    expect(downbeat.pad).toEqual(["C4", "E4", "G4"]);
    expect(downbeat.bass).toBe("C2");
    expect(downbeat.kick).toBe(true);
    expect(scoreStep(1).bass).toBeNull();
    expect(scoreStep(2).bass).toBe("G2");
  });

  it("wraps after 8 bars", () => {
    expect(scoreStep(64)).toEqual(scoreStep(0));
    expect(scoreStep(8 * 3 + 4).bar).toBe(3);
  });
});

describe("music layering", () => {
  it("is pad only at rest and every layer in action", () => {
    expect(musicLayerLevels(0)).toEqual({ pad: 1, bass: 0, melody: 0, drums: 0 });
    expect(musicLayerLevels(1)).toEqual({ pad: 1, bass: 1, melody: 1, drums: 1 });
  });

  it("brings in the tune at a walk but saves drums for action", () => {
    const walk = musicLayerLevels(0.35);
    expect(walk.bass).toBe(1);
    expect(walk.melody).toBe(1);
    expect(walk.drums).toBe(0);
  });

  it("rises fast and falls slowly", () => {
    expect(smoothIntensity(0, 1, 0.2)).toBeCloseTo(0.5);
    expect(smoothIntensity(1, 0, 1)).toBeCloseTo(0.8);
    expect(smoothIntensity(0.5, 0.5, 1)).toBe(0.5);
    expect(smoothIntensity(0.4, 0.5, 10)).toBe(0.5);
  });
});
