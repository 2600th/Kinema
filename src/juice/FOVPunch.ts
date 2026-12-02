import { type SpringState, stepSpring } from "@core/spring";

/**
 * FOV spring for speed/impact feedback.
 * Uses a damped spring to smoothly return the punch offset to zero.
 */
export class FOVPunch {
  private spring: SpringState = { value: 0, velocity: 0 };
  private stiffness = 150;
  private damping = 12;

  /** Add an impulse in degrees. Typical values: 3–8. */
  punch(amount: number): void {
    this.spring.velocity += amount * 30; // scale impulse into velocity space
  }

  /**
   * Advance the spring simulation.
   * Returns the current FOV offset in degrees (add to base FOV).
   */
  update(dt: number): number {
    // Sub-stepped, so a long frame (hitch, throttled window) cannot make the spring run away.
    stepSpring(this.spring, this.stiffness, this.damping, dt);

    // Snap to zero when settled
    if (Math.abs(this.spring.value) < 0.001 && Math.abs(this.spring.velocity) < 0.01) {
      this.spring.value = 0;
      this.spring.velocity = 0;
    }

    return this.spring.value;
  }

  /** Immediately reset to zero with no spring animation. */
  reset(): void {
    this.spring.value = 0;
    this.spring.velocity = 0;
  }
}
