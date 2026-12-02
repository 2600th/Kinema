export interface AdaptiveResolutionOptions {
  /** Frame time we try to hold, in ms (60 fps). */
  targetFrameMs: number;
  /** Lowest render scale the controller may choose (multiplies the user's resolution scale). */
  minScale: number;
  /** Scale removed when frames run long. */
  stepDown: number;
  /** Scale added when probing back up. */
  stepUp: number;
  /** Length of one measurement window, in seconds. */
  windowSeconds: number;
  /** Frames longer than this (tab switches, long stalls) are ignored entirely. */
  hitchMs: number;
  /** Window median above target * this ratio triggers a step down. */
  slowRatio: number;
  /** Window median below target * this ratio counts as a "good" window. */
  goodRatio: number;
  /** Good time required before probing up; doubles each time a probe has to be undone. */
  initialUpDelaySeconds: number;
  maxUpDelaySeconds: number;
  /** A step down that improves the median by less than this ratio is undone (CPU-bound). */
  minDownscaleGain: number;
  /** After an ineffective step down, hold off further step downs for this long. */
  cpuBoundHoldSeconds: number;
}

export const DEFAULT_ADAPTIVE_RESOLUTION: Readonly<AdaptiveResolutionOptions> = Object.freeze({
  targetFrameMs: 1000 / 60,
  minScale: 0.6,
  stepDown: 0.1,
  stepUp: 0.05,
  windowSeconds: 0.5,
  hitchMs: 250,
  slowRatio: 1.2,
  goodRatio: 1.06,
  initialUpDelaySeconds: 3,
  maxUpDelaySeconds: 30,
  minDownscaleGain: 0.04,
  cpuBoundHoldSeconds: 10,
});

const MIN_FRAMES_PER_WINDOW = 3;
/** Enough for a 0.5 s window at 480 Hz; extra frames in a window are simply not sampled. */
const MAX_FRAMES_PER_WINDOW = 256;
const PROBE_CONFIRM_SECONDS = 2;

/**
 * Dynamic resolution from frame pacing alone (no GPU timer queries, so it works on every
 * backend). Each short window is judged by its median frame interval, so one-off spikes (GC,
 * shader compiles) do not count; sustained slow windows lower the
 * render scale, sustained on-target windows probe it back up with exponential backoff so a
 * device that cannot hold the higher scale stops oscillating. A step down that does not make
 * frames faster means the bottleneck is the CPU (physics, scripts), so it is undone rather than
 * blurring the image for nothing.
 */
export class AdaptiveResolution {
  private readonly options: AdaptiveResolutionOptions;
  private scaleValue = 1;
  private windowTime = 0;
  private windowFrames = 0;
  private readonly windowSamples = new Float32Array(MAX_FRAMES_PER_WINDOW);
  private goodTime = 0;
  private upDelay: number;
  private lastChange: "up" | "down" | null = null;
  private avgBeforeDown = 0;
  private downHold = 0;

  constructor(options: Partial<AdaptiveResolutionOptions> = {}) {
    this.options = { ...DEFAULT_ADAPTIVE_RESOLUTION, ...options };
    this.upDelay = this.options.initialUpDelaySeconds;
  }

  get scale(): number {
    return this.scaleValue;
  }

  reset(): void {
    this.scaleValue = 1;
    this.windowTime = 0;
    this.windowFrames = 0;
    this.goodTime = 0;
    this.upDelay = this.options.initialUpDelaySeconds;
    this.lastChange = null;
    this.downHold = 0;
  }

  /**
   * Feed one frame interval (ms). Returns the new scale when it changed, otherwise null.
   */
  update(frameMs: number): number | null {
    const o = this.options;
    if (!(frameMs > 0) || frameMs > o.hitchMs) return null;

    this.windowTime += frameMs / 1000;
    if (this.windowFrames < MAX_FRAMES_PER_WINDOW) this.windowSamples[this.windowFrames] = frameMs;
    this.windowFrames++;
    this.downHold = Math.max(0, this.downHold - frameMs / 1000);
    if (this.windowTime < o.windowSeconds) return null;

    const frames = Math.min(this.windowFrames, MAX_FRAMES_PER_WINDOW);
    const sorted = this.windowSamples.subarray(0, frames).sort();
    const avg = sorted[frames >> 1];
    const windowSeconds = this.windowTime;
    this.windowTime = 0;
    this.windowFrames = 0;
    if (frames < MIN_FRAMES_PER_WINDOW) return null;

    // Judge the previous step down before anything else.
    if (this.lastChange === "down") {
      this.lastChange = null;
      const gain = (this.avgBeforeDown - avg) / this.avgBeforeDown;
      if (gain < o.minDownscaleGain) {
        this.downHold = o.cpuBoundHoldSeconds;
        return this.setScale(this.scaleValue + o.stepDown);
      }
    }

    if (avg > o.targetFrameMs * o.slowRatio) {
      this.goodTime = 0;
      if (this.lastChange === "up") {
        this.upDelay = Math.min(o.maxUpDelaySeconds, this.upDelay * 2);
      }
      this.lastChange = null;
      if (this.downHold > 0 || this.scaleValue <= o.minScale) return null;
      this.avgBeforeDown = avg;
      this.lastChange = "down";
      return this.setScale(this.scaleValue - o.stepDown);
    }

    if (avg < o.targetFrameMs * o.goodRatio) {
      this.goodTime += windowSeconds;
      // A probe that has held for a couple of seconds is confirmed; later slowdowns are new load.
      if (this.lastChange === "up" && this.goodTime >= PROBE_CONFIRM_SECONDS) this.lastChange = null;
      if (this.goodTime >= this.upDelay && this.scaleValue < 1) {
        this.goodTime = 0;
        this.lastChange = "up";
        return this.setScale(this.scaleValue + o.stepUp);
      }
      return null;
    }

    // Between thresholds: hold steady.
    this.goodTime = 0;
    return null;
  }

  private setScale(next: number): number | null {
    const clamped = Math.round(Math.min(1, Math.max(this.options.minScale, next)) * 100) / 100;
    if (clamped === this.scaleValue) return null;
    this.scaleValue = clamped;
    return clamped;
  }
}
