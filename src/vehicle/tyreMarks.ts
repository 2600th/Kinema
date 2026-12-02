import type * as THREE from "three";

/** One wheel laying rubber this tick. The objects are reused between ticks: copy to keep. */
export interface TyreMark {
  /** Wheel index on its vehicle, so each wheel's ribbon stays continuous. */
  wheel: number;
  /** World contact point of the tyre. */
  position: THREE.Vector3;
  /** 0..1: how hard the tyre is scrubbing, and so how dark the mark is. */
  intensity: number;
}

export interface TyreMarkTuning {
  /** Drift amount above which the rear tyres start to mark. */
  readonly driftMin: number;
  /** Speed (m/s) above which braking locks the wheels enough to mark, and where the mark is darkest. */
  readonly brakeSpeedMin: number;
  readonly brakeSpeedFull: number;
  /** The handbrake locks the rears at lower speeds than the foot brake. */
  readonly handbrakeSpeedMin: number;
  readonly handbrakeSpeedFull: number;
}

export const TYRE_MARK_TUNING: TyreMarkTuning = {
  driftMin: 0.3,
  brakeSpeedMin: 5,
  brakeSpeedFull: 16,
  handbrakeSpeedMin: 3,
  handbrakeSpeedFull: 12,
};

const ramp = (value: number, from: number, to: number): number =>
  Math.min(1, Math.max(0, (value - from) / Math.max(0.0001, to - from)));

/** True while the throttle is held against the direction of travel: the foot brake. */
export function isServiceBraking(throttle: number, forwardSpeed: number): boolean {
  return (throttle < -0.01 && forwardSpeed > 0.5) || (throttle > 0.01 && forwardSpeed < -0.5);
}

/**
 * How hard one grounded tyre is scrubbing the road, 0 (rolling cleanly) to 1.
 * Braking marks all four wheels, the handbrake and a drift mark the rears.
 */
export function resolveTyreMarkIntensity(
  rearWheel: boolean,
  driftAmount: number,
  serviceBraking: boolean,
  handbrake: boolean,
  planarSpeed: number,
  tuning: TyreMarkTuning = TYRE_MARK_TUNING,
): number {
  let intensity = 0;
  if (serviceBraking && planarSpeed > tuning.brakeSpeedMin) {
    intensity = 0.45 + 0.55 * ramp(planarSpeed, tuning.brakeSpeedMin, tuning.brakeSpeedFull);
  }
  if (rearWheel) {
    if (handbrake && planarSpeed > tuning.handbrakeSpeedMin) {
      intensity = Math.max(
        intensity,
        0.55 + 0.45 * ramp(planarSpeed, tuning.handbrakeSpeedMin, tuning.handbrakeSpeedFull),
      );
    }
    if (driftAmount > tuning.driftMin) {
      intensity = Math.max(intensity, ramp(driftAmount, tuning.driftMin, 1));
    }
  }
  return intensity;
}
