/** Largest bank angle while running (radians, ~12.6°). */
export const RUN_LEAN_MAX = 0.22;
/** Share of the physical lean to show: a full banked-runner lean reads as falling over. */
const RUN_LEAN_SCALE = 0.3;
const GRAVITY = 9.81;

/**
 * Bank angle for a runner turning at `turnRate` (rad/s, positive = yaw increasing) at
 * `speed` (m/s). A real runner leans by atan(v·ω/g) into the turn; positive yaw turns toward
 * the hero's local +X, which a negative roll about the facing axis leans into.
 */
export function computeRunLean(speed: number, turnRate: number): number {
  const lean = -Math.atan((speed * turnRate) / GRAVITY) * RUN_LEAN_SCALE;
  return Math.max(-RUN_LEAN_MAX, Math.min(RUN_LEAN_MAX, lean));
}
