/**
 * Platformer camera framing helpers (pure maths, no three.js state).
 *
 * VerticalFraming keeps the camera's height anchored to the last ground height while the
 * player is airborne, so ordinary jumps don't bob the whole view; it only follows once the
 * player leaves a rise/fall band, and settles to the new ground height after landing.
 *
 * autoRecenterYawStep trails the camera behind the direction of travel after the player
 * stops steering the camera, the way console platformer cameras drift back behind the hero.
 * restPitchStep does the same for tilt: back up to the raised view that looks down on the hero.
 *
 * nearPlaneReach is how far the near plane's corners sit from the eye, which is how much room
 * the camera needs from any surface before that surface gets cut open on screen.
 */

/** Frame-rate independent exponential approach (same shape as THREE.MathUtils.damp). */
export function damp(current: number, target: number, lambda: number, dt: number): number {
  return current + (target - current) * (1 - Math.exp(-lambda * dt));
}

export interface VerticalFramingOptions {
  /** Metres the player may rise above the anchor before the camera follows. */
  riseAllowance: number;
  /** Metres the player may fall below the anchor before the camera follows. */
  fallAllowance: number;
  /** Rate at which the anchor settles to the ground height while grounded. */
  groundSettleRate: number;
  /** Rate at which the anchor chases once the player leaves the band. */
  escapeRate: number;
}

export const DEFAULT_VERTICAL_FRAMING: VerticalFramingOptions = {
  riseAllowance: 1.6,
  fallAllowance: 1.2,
  groundSettleRate: 14,
  escapeRate: 9,
};

export class VerticalFraming {
  private anchorY: number | null = null;

  constructor(private readonly options: VerticalFramingOptions = DEFAULT_VERTICAL_FRAMING) {}

  /** Forget the anchor (teleport, respawn, vehicle exit). */
  reset(y?: number): void {
    this.anchorY = y ?? null;
  }

  /** Move the anchor with a rigid teleport (e.g. a portal) so framing continues unchanged. */
  shift(dy: number): void {
    if (this.anchorY !== null) this.anchorY += dy;
  }

  /**
   * @param playerY current player height
   * @param airborne true only for jump/fall states (not ladders, ropes or vehicles)
   * @returns the height the camera pivot should frame
   */
  update(playerY: number, airborne: boolean, dt: number): number {
    if (this.anchorY === null || !Number.isFinite(this.anchorY)) {
      this.anchorY = playerY;
      return playerY;
    }
    const { riseAllowance, fallAllowance, groundSettleRate, escapeRate } = this.options;
    if (!airborne) {
      this.anchorY = damp(this.anchorY, playerY, groundSettleRate, dt);
    } else if (playerY > this.anchorY + riseAllowance) {
      this.anchorY = damp(this.anchorY, playerY - riseAllowance, escapeRate, dt);
    } else if (playerY < this.anchorY - fallAllowance) {
      // Falling past the band: follow quickly so the player never drops out of frame.
      this.anchorY = damp(this.anchorY, playerY + fallAllowance, escapeRate * 1.6, dt);
    }
    return this.anchorY;
  }
}

export interface AutoRecenterOptions {
  /** Seconds without look input before recentering starts. */
  idleDelay: number;
  /** Planar speed (m/s) at which recentering reaches full strength. */
  fullSpeed: number;
  /** Max yaw rate (rad/s) at full strength. */
  maxRate: number;
  /** Skip when travel points back toward the camera beyond this angle (rad). */
  maxAngle: number;
}

export const DEFAULT_AUTO_RECENTER: AutoRecenterOptions = {
  idleDelay: 1.1,
  fullSpeed: 6,
  maxRate: 1.0,
  maxAngle: 1.3,
};

/** Shortest signed angle from `from` to `to` in (-PI, PI]. */
export function shortestAngle(from: number, to: number): number {
  const twoPi = Math.PI * 2;
  return ((((to - from) % twoPi) + Math.PI * 3) % twoPi) - Math.PI;
}

/**
 * Yaw change this frame that drifts the camera behind the travel direction.
 * `behindYaw` is the camera yaw that places it behind the velocity vector.
 */
export function autoRecenterYawStep(
  currentYaw: number,
  behindYaw: number,
  planarSpeed: number,
  idleTime: number,
  dt: number,
  options: AutoRecenterOptions = DEFAULT_AUTO_RECENTER,
): number {
  if (idleTime < options.idleDelay || planarSpeed < 0.6) return 0;
  const delta = shortestAngle(currentYaw, behindYaw);
  if (Math.abs(delta) > options.maxAngle) return 0;
  const ramp = Math.min(1, (idleTime - options.idleDelay) / 0.8);
  // Weaker for diagonal travel so camera-relative steering doesn't spiral the player.
  const alignment = Math.cos(delta);
  const strength = Math.min(1, planarSpeed / options.fullSpeed) * ramp * alignment;
  const maxStep = options.maxRate * strength * dt;
  // Ease in as the camera closes on the target so it never snaps.
  const step = delta * (1 - Math.exp(-2.2 * strength * dt));
  return Math.max(-maxStep, Math.min(maxStep, step));
}

/**
 * Pitch change this frame that eases the camera back to its resting tilt. Same gate as the yaw
 * drift: only once the player has let go of the camera, and only while the target is moving.
 */
export function restPitchStep(
  currentPitch: number,
  restPitch: number,
  planarSpeed: number,
  idleTime: number,
  dt: number,
  options: AutoRecenterOptions = DEFAULT_AUTO_RECENTER,
): number {
  if (idleTime < options.idleDelay || planarSpeed < 0.6) return 0;
  const ramp = Math.min(1, (idleTime - options.idleDelay) / 0.8);
  const strength = Math.min(1, planarSpeed / options.fullSpeed) * ramp;
  // Tilt moves slower than yaw: a rising or sinking horizon is the more noticeable of the two.
  const maxStep = options.maxRate * 0.6 * strength * dt;
  const step = (restPitch - currentPitch) * (1 - Math.exp(-2.2 * strength * dt));
  return Math.max(-maxStep, Math.min(maxStep, step));
}

/**
 * Distance from the eye to a corner of the near plane. A surface nearer to the camera than this
 * can cross the near plane and be clipped open, so the camera's collision ball must be at least
 * this big.
 */
export function nearPlaneReach(near: number, fovDegrees: number, aspect: number): number {
  const halfHeight = Math.tan((fovDegrees * Math.PI) / 360);
  return near * Math.sqrt(1 + halfHeight * halfHeight * (1 + aspect * aspect));
}

/**
 * The steepest pitch (radians above level) at which a camera `distance` behind a pivot still
 * fits under a roof, leaving `clearance` between the two. Negative when the pivot itself is
 * closer to the roof than that: the camera then looks slightly up at the hero.
 */
export function pitchUnderRoof(pivotY: number, roofY: number, distance: number, clearance: number): number {
  if (distance <= 0) return 0;
  const rise = roofY - clearance - pivotY;
  return Math.asin(Math.min(1, Math.max(-0.35, rise / distance)));
}
