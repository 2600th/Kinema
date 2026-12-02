/**
 * Squash & stretch spring for character juice.
 *
 * `value` is the vertical stretch amount: +0.1 means 10% taller (and thinner, see
 * volumePreservingScale), -0.1 means squashed. An underdamped spring gives the short
 * cartoon wobble after a jump or landing; `setTarget` adds a gentle sustained stretch
 * (e.g. while falling fast).
 */
export interface SquashStretchOptions {
  stiffness: number;
  damping: number;
  /** Hard clamp on |value| so extreme impulses never look broken. */
  limit: number;
}

export const DEFAULT_SQUASH_STRETCH: SquashStretchOptions = {
  stiffness: 380,
  damping: 16,
  limit: 0.3,
};

/** Largest integration step; bigger frames are sub-stepped so the spring stays stable. */
const MAX_STEP = 1 / 120;

export class SquashStretch {
  private value = 0;
  private velocity = 0;
  private target = 0;

  constructor(private readonly options: SquashStretchOptions = DEFAULT_SQUASH_STRETCH) {}

  get current(): number {
    return this.value;
  }

  /** Kick the spring; positive stretches, negative squashes. Units: stretch per second. */
  impulse(amount: number): void {
    this.velocity += amount;
  }

  /** Rest value the spring settles toward (0 = neutral). */
  setTarget(target: number): void {
    this.target = Math.max(-this.options.limit, Math.min(this.options.limit, target));
  }

  update(dt: number): number {
    if (!(dt > 0)) return this.value;
    const { stiffness, damping, limit } = this.options;
    let remaining = Math.min(dt, 0.25);
    while (remaining > 1e-6) {
      const step = Math.min(MAX_STEP, remaining);
      remaining -= step;
      // Semi-implicit Euler: update velocity first, then position.
      this.velocity += (-stiffness * (this.value - this.target) - damping * this.velocity) * step;
      this.value += this.velocity * step;
      if (this.value > limit || this.value < -limit) {
        this.value = Math.max(-limit, Math.min(limit, this.value));
        this.velocity = 0;
      }
    }
    if (Math.abs(this.value - this.target) < 1e-4 && Math.abs(this.velocity) < 1e-3) {
      this.value = this.target;
      this.velocity = 0;
    }
    return this.value;
  }

  reset(): void {
    this.value = 0;
    this.velocity = 0;
    this.target = 0;
  }
}

/** Per-axis scale for a stretch amount that keeps the volume constant (x·y·z = 1). */
export function volumePreservingScale(stretch: number): { xz: number; y: number } {
  const y = Math.max(0.05, 1 + stretch);
  return { xz: 1 / Math.sqrt(y), y };
}
