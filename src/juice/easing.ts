/**
 * Easing curves over t in [0, 1] for one-shot motion (a flag raising, a card popping in).
 * Motion that can be interrupted or pushed around mid-way belongs on a spring instead
 * (see `@core/spring` and `SquashStretch`), which is why there is no tween engine here.
 */
export type Easing = (t: number) => number;

export const clamp01 = (t: number): number => (t < 0 ? 0 : t > 1 ? 1 : t);

export const easeOutCubic: Easing = (t) => 1 - (1 - t) ** 3;
export const easeInCubic: Easing = (t) => t * t * t;
export const easeInOutCubic: Easing = (t) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
export const easeInOutSine: Easing = (t) => 0.5 - Math.cos(Math.PI * t) / 2;

/** Overshoots the end and settles back; `overshoot` 1.7 is the classic ~10% past. */
export function easeOutBack(t: number, overshoot = 1.70158): number {
  const x = t - 1;
  return 1 + (overshoot + 1) * x * x * x + overshoot * x * x;
}

/** Rings around the end value a few times before resting on it. */
export const easeOutElastic: Easing = (t) => {
  if (t <= 0) return 0;
  if (t >= 1) return 1;
  return 2 ** (-10 * t) * Math.sin(((t * 10 - 0.75) * (2 * Math.PI)) / 3) + 1;
};

/** Drops onto the end value and bounces three times, like a ball. */
export const easeOutBounce: Easing = (t) => {
  const n = 7.5625;
  const d = 2.75;
  if (t < 1 / d) return n * t * t;
  if (t < 2 / d) return n * (t - 1.5 / d) ** 2 + 0.75;
  if (t < 2.5 / d) return n * (t - 2.25 / d) ** 2 + 0.9375;
  return n * (t - 2.625 / d) ** 2 + 0.984375;
};

/** Progress of a sub-interval: 0 before `start`, 1 after `start + duration` (both in the caller's units). */
export function segment(time: number, start: number, duration: number): number {
  return clamp01((time - start) / duration);
}

/** 0 → 1 → 0 over t in [0, 1], peaking at `peak`; for pops and pulses. */
export function pulse(t: number, peak = 0.3): number {
  if (t <= 0 || t >= 1) return 0;
  return t < peak ? easeOutCubic(t / peak) : 1 - easeInOutSine((t - peak) / (1 - peak));
}
