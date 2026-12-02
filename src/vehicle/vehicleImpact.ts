/**
 * Smallest per-step velocity change (m/s) that reads as a crash or a hard landing. Braking,
 * steering and the drive assists move a vehicle by well under 0.5 m/s per 60 Hz step; a wall
 * or the ground arriving fast takes several m/s away at once.
 */
export const VEHICLE_IMPACT_MIN_SPEED = 2.5;

export interface VehicleImpact {
  /** Speed lost to the hit (m/s). */
  impactSpeed: number;
  /** True when the hit stopped a fall rather than horizontal travel. */
  landing: boolean;
}

interface Velocity {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

/**
 * Compare a vehicle's velocity across one physics step (`before` after the controller's own
 * impulses, `after` once the world has stepped) and report a crash or a hard landing.
 */
export function detectVehicleImpact(before: Velocity, after: Velocity): VehicleImpact | null {
  const planarChange = Math.hypot(after.x - before.x, after.z - before.z);
  // Only a fall being stopped counts as a landing; a jump rising from rest never does.
  const landingChange = before.y < 0 ? Math.min(-before.y, after.y - before.y) : 0;
  const impactSpeed = Math.max(planarChange, landingChange);
  if (impactSpeed < VEHICLE_IMPACT_MIN_SPEED) return null;
  return { impactSpeed, landing: landingChange >= planarChange };
}

/** Airborne time (s) before a touchdown counts as a landing: skips bumps and kerb hops. */
const LANDING_MIN_AIR_TIME = 0.2;

/**
 * Reports touchdowns after real air time. A suspension soaks a landing up over several steps,
 * so the fastest fall seen while airborne is the impact, not any single step's change.
 */
export class VehicleLandingTracker {
  private airTime = 0;
  private fallSpeed = 0;

  /** Feed one step; returns the landing's impact speed (m/s) on a hard touchdown, else null. */
  update(grounded: boolean, verticalVelocity: number, dt: number): number | null {
    if (!grounded) {
      this.airTime += dt;
      this.fallSpeed = Math.max(this.fallSpeed, -verticalVelocity);
      return null;
    }
    const landed = this.airTime >= LANDING_MIN_AIR_TIME && this.fallSpeed >= VEHICLE_IMPACT_MIN_SPEED;
    const impactSpeed = this.fallSpeed;
    this.reset();
    return landed ? impactSpeed : null;
  }

  reset(): void {
    this.airTime = 0;
    this.fallSpeed = 0;
  }
}
