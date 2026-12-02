import { type InputState, STATE } from "@core/types";
import type { CharacterMode, PlayerContext } from "./CharacterMode";

/**
 * Rope locomotion mode — manages state while attached to a rope.
 * Clears jump buffer, resets air jumps, and forces air FSM state.
 * Actual rope physics are handled externally; this mode prevents
 * other locomotion from interfering.
 */
export class RopeMode implements CharacterMode {
  readonly id = "rope";

  enter(ctx: PlayerContext): void {
    ctx.jumpBufferRemaining = 0;
    ctx.onLadder = false;
    // Uncrouch
    ctx.isCrouched = false;
    ctx.crouchReleaseGraceRemaining = 0;
    ctx.floatingDistance = ctx.config.capsuleRadius + ctx.config.floatHeight;
    // Reset air jumps so player can jump off rope
    ctx.remainingAirJumps = ctx.config.maxAirJumps;
    // The rope drives the hero's velocity outright (PhysicsRope), so gravity stays off.
    ctx.motor.setGravityScale(ctx.body, 0);
    // Not grounded while on rope
    const wasGrounded = ctx.isGrounded;
    ctx.isGrounded = false;
    ctx.canJump = false;
    ctx.motor.clearGroundedGrace();
    if (wasGrounded) {
      ctx.eventBus.emit("player:grounded", false);
    }
    if (ctx.fsm.current !== STATE.rope) {
      ctx.fsm.requestState(STATE.rope);
    }
  }

  fixedUpdate(ctx: PlayerContext, _input: InputState, _dt: number): string | null {
    // Released: hand over to air before anything can pin the FSM back on the rope state.
    if (!ctx.ropeAttached) {
      return "air";
    }

    // While attached, keep clearing the jump buffer and hold the rope state.
    ctx.jumpBufferRemaining = 0;
    if (ctx.fsm.current !== STATE.rope) {
      ctx.fsm.requestState(STATE.rope);
    }
    return null;
  }

  exit(ctx: PlayerContext): void {
    // Whatever ended the hang (jump, drop, respawn), never leave the FSM in the rope pose.
    if (ctx.fsm.current === STATE.rope) {
      ctx.fsm.requestState(STATE.air);
    }
  }
}
