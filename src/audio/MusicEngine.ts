import * as Tone from "tone";
import { createSafeDynamicsStage } from "./createSafeDynamicsStage";
import { type LayerLevels, musicLayerLevels, SCORE_BPM, SCORE_SWING, scoreStep, smoothIntensity } from "./musicScore";

/** Skip gain automation until a layer moves by at least this much. */
const LEVEL_EPSILON = 0.02;
const LAYER_RAMP_SECONDS = 0.4;
const LAYERS = ["pad", "bass", "melody", "drums"] as const;

/**
 * Adaptive playback of the "Toybox Stroll" score (see musicScore.ts).
 * One eighth-note clock drives four layers whose gains follow gameplay intensity:
 * pad at rest, bass + glockenspiel melody while moving, a light drum kit in action.
 */
export class MusicEngine {
  readonly output: Tone.Gain;

  // Instruments
  private padSynth: Tone.PolySynth;
  private bassSynth: Tone.Synth;
  private melodySynth: Tone.FMSynth;
  private kick: Tone.MembraneSynth;
  private snare: Tone.NoiseSynth;
  private hat: Tone.NoiseSynth;
  private hatFilter: Tone.Filter;

  // Per-layer gain nodes for intensity crossfading
  private padGain: Tone.Gain;
  private bassGain: Tone.Gain;
  private melodyGain: Tone.Gain;
  private drumGain: Tone.Gain;
  private layerGains: Record<keyof LayerLevels, Tone.Gain>;

  // Effects chain: tonal layers get delay + reverb, drums stay dry
  private feedbackDelay: Tone.FeedbackDelay;
  private reverb: Tone.Reverb;
  private compressor: Tone.Compressor | Tone.Gain;
  private limiter: Tone.Limiter | Tone.Gain;
  private effectsBus: Tone.Gain;

  private clock: Tone.Loop | null = null;
  private step = 0;

  // State
  private running = false;
  private duckedVolume = 1;
  private targetVolume = 1;
  private stopGeneration = 0;
  private targetIntensity = 0;
  private intensity = 0;
  private lastIntensityTime = 0;
  private appliedLevels: LayerLevels = musicLayerLevels(0);

  constructor() {
    this.output = new Tone.Gain(0); // starts silent for fade-in

    this.feedbackDelay = new Tone.FeedbackDelay({ delayTime: "8n.", feedback: 0.22, wet: 0.16 });
    this.reverb = new Tone.Reverb({ decay: 2.8, wet: 0.26 });
    const dynamicsStage = createSafeDynamicsStage(
      "Music bus",
      { threshold: -18, ratio: 2.5, attack: 0.02, release: 0.2 },
      { threshold: -1 },
    );
    this.compressor = dynamicsStage.compressor;
    this.limiter = dynamicsStage.limiter;
    if (dynamicsStage.degraded) {
      console.warn("[MusicEngine] Dynamics processing disabled on this device for compatibility.");
    }

    this.effectsBus = new Tone.Gain(1);
    this.effectsBus.chain(this.feedbackDelay, this.reverb, this.compressor);
    this.compressor.chain(this.limiter, this.output);

    const levels = this.appliedLevels;
    this.padGain = new Tone.Gain(levels.pad).connect(this.effectsBus);
    this.bassGain = new Tone.Gain(levels.bass).connect(this.effectsBus);
    this.melodyGain = new Tone.Gain(levels.melody).connect(this.effectsBus);
    this.drumGain = new Tone.Gain(levels.drums).connect(this.compressor);
    this.layerGains = { pad: this.padGain, bass: this.bassGain, melody: this.melodyGain, drums: this.drumGain };

    // Pad: soft fat-triangle chords that swell under everything
    this.padSynth = new Tone.PolySynth(Tone.Synth, {
      oscillator: { type: "fattriangle", count: 2, spread: 18 },
      envelope: { attack: 0.6, decay: 1.2, sustain: 0.55, release: 1.6 },
      volume: -21,
    }).connect(this.padGain);

    // Bass: round, short triangle for a bouncy oom-pah
    this.bassSynth = new Tone.Synth({
      oscillator: { type: "triangle" },
      envelope: { attack: 0.005, decay: 0.18, sustain: 0.25, release: 0.12 },
      volume: -11,
    }).connect(this.bassGain);

    // Melody: glockenspiel-like FM bell
    this.melodySynth = new Tone.FMSynth({
      harmonicity: 3.5,
      modulationIndex: 7,
      oscillator: { type: "sine" },
      modulation: { type: "sine" },
      envelope: { attack: 0.002, decay: 0.7, sustain: 0, release: 0.6 },
      modulationEnvelope: { attack: 0.002, decay: 0.25, sustain: 0, release: 0.2 },
      volume: -17,
    }).connect(this.melodyGain);

    // Drums: soft kick, brushed snare, tick hat
    this.kick = new Tone.MembraneSynth({
      pitchDecay: 0.03,
      octaves: 5,
      envelope: { attack: 0.001, decay: 0.22, sustain: 0, release: 0.05 },
      volume: -13,
    }).connect(this.drumGain);
    this.snare = new Tone.NoiseSynth({
      noise: { type: "pink" },
      envelope: { attack: 0.001, decay: 0.12, sustain: 0, release: 0.04 },
      volume: -24,
    }).connect(this.drumGain);
    this.hatFilter = new Tone.Filter({ type: "highpass", frequency: 7500 }).connect(this.drumGain);
    this.hat = new Tone.NoiseSynth({
      noise: { type: "white" },
      envelope: { attack: 0.001, decay: 0.035, sustain: 0, release: 0.02 },
      volume: -30,
    }).connect(this.hatFilter);
  }

  start(fadeInSec = 2): void {
    if (this.running) return;
    this.running = true;
    this.stopGeneration++;

    const transport = Tone.getTransport();
    transport.bpm.value = SCORE_BPM;
    transport.swing = SCORE_SWING;
    transport.swingSubdivision = "8n";

    const eighth = Tone.Time("8n").toSeconds();
    const barHold = Tone.Time("1m").toSeconds() * 0.92;
    this.step = 0;
    this.disposeClock();

    this.clock = new Tone.Loop((time) => {
      const s = scoreStep(this.step++);
      // After a main-thread stall (level loads, tab switches) Tone replays every missed tick at
      // once, all clamped to the current time. Skip late ticks: restarting a voice at the same
      // instant throws, and a burst of stacked notes sounds wrong anyway.
      if (time < Tone.getContext().currentTime) return;
      const velocity = s.accent ? 0.9 : 0.6;
      if (s.pad) this.padSynth.triggerAttackRelease([...s.pad], barHold, time, 0.7);
      if (s.bass) this.bassSynth.triggerAttackRelease(s.bass, eighth * 1.4, time, velocity);
      if (s.melody) this.melodySynth.triggerAttackRelease(s.melody, eighth * 0.9, time, velocity);
      // Drums cost CPU even when silent; only play them once their layer is audible.
      if (this.appliedLevels.drums <= LEVEL_EPSILON) return;
      if (s.kick) this.kick.triggerAttackRelease("C1", "16n", time, velocity);
      if (s.snare) this.snare.triggerAttackRelease("16n", time, 0.8);
      if (s.hat) this.hat.triggerAttackRelease("32n", time, velocity);
    }, "8n");
    this.clock.start(0);
    transport.start();

    this.lastIntensityTime = Tone.now();
    this.applyLevels(true);

    // Fade in
    this.output.gain.cancelScheduledValues(Tone.now());
    this.output.gain.setValueAtTime(0, Tone.now());
    this.output.gain.linearRampToValueAtTime(this.targetVolume * this.duckedVolume, Tone.now() + fadeInSec);
  }

  stop(fadeOutSec = 1.5): void {
    if (!this.running) return;
    this.running = false;

    const now = Tone.now();
    this.output.gain.cancelScheduledValues(now);
    this.output.gain.setValueAtTime(this.output.gain.value, now);
    this.output.gain.linearRampToValueAtTime(0, now + fadeOutSec);

    const gen = this.stopGeneration;
    setTimeout(
      () => {
        if (this.stopGeneration !== gen) return;
        this.disposeClock();
        Tone.getTransport().stop();
      },
      fadeOutSec * 1000 + 100,
    );
  }

  /** Set music intensity (0..1). Smoothed internally, so calling it every frame is fine. */
  setIntensity(value: number): void {
    this.targetIntensity = Math.max(0, Math.min(1, value));
    if (!this.running) {
      this.intensity = this.targetIntensity;
      return;
    }
    const now = Tone.now();
    this.intensity = smoothIntensity(this.intensity, this.targetIntensity, now - this.lastIntensityTime);
    this.lastIntensityTime = now;
    this.applyLevels(false);
  }

  private applyLevels(force: boolean): void {
    const next = musicLayerLevels(this.intensity);
    for (const layer of LAYERS) {
      if (!force && Math.abs(next[layer] - this.appliedLevels[layer]) <= LEVEL_EPSILON) continue;
      this.layerGains[layer].gain.rampTo(next[layer], LAYER_RAMP_SECONDS);
      this.appliedLevels[layer] = next[layer];
    }
  }

  setVolume(v: number): void {
    this.targetVolume = Math.max(0, Math.min(1, v));
    if (this.running) {
      this.output.gain.rampTo(this.targetVolume * this.duckedVolume, 0.1);
    }
  }

  duck(amount = 0.3): void {
    this.duckedVolume = amount;
    if (this.running) {
      this.output.gain.rampTo(this.targetVolume * this.duckedVolume, 0.3);
    }
  }

  unduck(): void {
    this.duckedVolume = 1;
    if (this.running) {
      this.output.gain.rampTo(this.targetVolume * this.duckedVolume, 0.3);
    }
  }

  private disposeClock(): void {
    this.clock?.stop();
    this.clock?.dispose();
    this.clock = null;
  }

  dispose(): void {
    this.running = false;
    this.output.gain.cancelScheduledValues(Tone.now());
    this.output.gain.value = 0;

    this.disposeClock();
    Tone.getTransport().stop();

    this.padSynth.dispose();
    this.bassSynth.dispose();
    this.melodySynth.dispose();
    this.kick.dispose();
    this.snare.dispose();
    this.hat.dispose();
    this.hatFilter.dispose();
    this.padGain.dispose();
    this.bassGain.dispose();
    this.melodyGain.dispose();
    this.drumGain.dispose();
    this.feedbackDelay.dispose();
    this.reverb.dispose();
    this.compressor.dispose();
    this.limiter.dispose();
    this.effectsBus.dispose();
    this.output.dispose();
  }
}
