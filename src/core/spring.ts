/** Damped spring state (displacement from rest and its velocity). */
export interface SpringState {
  value: number;
  velocity: number;
}

/** Largest integration step; keeps stiff springs stable however long the frame is. */
const MAX_STEP = 1 / 120;

/**
 * Advance a damped spring toward 0 by `dt` seconds with semi-implicit Euler, sub-stepped so a
 * long frame (low frame rate, hitch, background tab) cannot make it diverge. `force` is an
 * optional constant acceleration applied during the step.
 */
export function stepSpring(state: SpringState, stiffness: number, damping: number, dt: number, force = 0): void {
  let remaining = Math.min(Math.max(dt, 0), 0.25);
  while (remaining > 1e-6) {
    const h = Math.min(MAX_STEP, remaining);
    remaining -= h;
    state.velocity += (force - stiffness * state.value - damping * state.velocity) * h;
    state.value += state.velocity * h;
  }
}
