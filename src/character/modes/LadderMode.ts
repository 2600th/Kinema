import { type InputState, type LadderZone, STATE } from "@core/types";
import RAPIER from "@dimforge/rapier3d";
import * as THREE from "three";
import type { CharacterMode, PlayerContext } from "./CharacterMode";

const _ladderProbePoint = new THREE.Vector3();
const _rv3A = new RAPIER.Vector3(0, 0, 0);

function _setRV(v: RAPIER.Vector3, x: number, y: number, z: number): RAPIER.Vector3 {
  v.x = x;
  v.y = y;
  v.z = z;
  return v;
}

/** How far from the rungs the hero's centre is held: the capsule's radius and a finger of air. */
const CLIMB_STANDOFF = 0.34;
/** How hard the hero is pulled onto the climbing line (1/s), and the most it moves them (m/s). */
const CLIMB_ALIGN_RATE = 9;
const CLIMB_ALIGN_MAX_SPEED = 2.4;
const CLIMB_TURN_RATE = 14;

/** The ladder whose zone holds `position` (the capsule's centre), or null. */
export function findLadder(
  zones: readonly LadderZone[],
  position: THREE.Vector3,
  capsuleHalfHeight: number,
): LadderZone | null {
  _ladderProbePoint.copy(position);
  _ladderProbePoint.y -= capsuleHalfHeight * 0.35;
  for (const zone of zones) {
    if (zone.bounds.containsPoint(_ladderProbePoint)) return zone;
  }
  return null;
}

/**
 * Ladder locomotion mode — vertical climbing with zero gravity,
 * jump dismount, and ladder zone detection.
 */
export class LadderMode implements CharacterMode {
  readonly id = "ladder";

  enter(ctx: PlayerContext): void {
    ctx.fsm.requestState(STATE.climb);
    ctx.onLadder = true;
    // Uncrouch on ladder
    ctx.isCrouched = false;
    ctx.crouchReleaseGraceRemaining = 0;
    ctx.floatingDistance = ctx.config.capsuleRadius + ctx.config.floatHeight;
    // Consider grounded for FSM purposes while on ladder
    const wasGrounded = ctx.isGrounded;
    ctx.isGrounded = true;
    ctx.canJump = true;
    ctx.remainingAirJumps = ctx.config.maxAirJumps;
    if (ctx.isGrounded !== wasGrounded) {
      ctx.eventBus.emit("player:grounded", ctx.isGrounded);
    }
  }

  exit(ctx: PlayerContext): void {
    ctx.fsm.requestState(STATE.idle);
    ctx.onLadder = false;
    // Restore gravity when leaving ladder
    if (ctx.motor.gravityScale === 0) {
      ctx.motor.setGravityScale(ctx.body, 1);
    }
  }

  fixedUpdate(ctx: PlayerContext, input: InputState, dt: number): string | null {
    const ladder = findLadder(ctx.ladderZones, ctx.currentPos, ctx.currentCapsuleHalfHeight);
    if (!ladder) {
      ctx.onLadder = false;
      return "grounded";
    }

    // FSM update
    ctx.fsm.update(dt);

    // The climb pose follows the hero's height, so it holds by itself when they stop.
    ctx.fsm.requestState(STATE.climb);

    // Face the rungs.
    const yaw = Math.atan2(-ladder.outward.x, -ladder.outward.z);
    const turn = ((yaw - ctx.mesh.rotation.y + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
    ctx.mesh.rotation.y += turn * (1 - Math.exp(-CLIMB_TURN_RATE * dt));

    this.handleLadderMovement(ctx, input, ladder);

    return null;
  }

  // ---------------------------------------------------------------------------
  //  Ladder movement
  // ---------------------------------------------------------------------------

  private handleLadderMovement(ctx: PlayerContext, input: InputState, ladder: LadderZone): void {
    const climbDir = (input.forward ? 1 : 0) - (input.backward ? 1 : 0);
    const climbSpeed = input.sprint ? 3.6 : 2.6;
    const lv = ctx.body.linvel();
    ctx.motor.setGravityScale(ctx.body, 0);
    // Pull the hero onto the climbing line: centred on the rungs, an arm's length off them.
    let alignX = (ladder.foot.x + ladder.outward.x * CLIMB_STANDOFF - ctx.currentPos.x) * CLIMB_ALIGN_RATE;
    let alignZ = (ladder.foot.z + ladder.outward.z * CLIMB_STANDOFF - ctx.currentPos.z) * CLIMB_ALIGN_RATE;
    const alignSpeed = Math.hypot(alignX, alignZ);
    if (alignSpeed > CLIMB_ALIGN_MAX_SPEED) {
      alignX *= CLIMB_ALIGN_MAX_SPEED / alignSpeed;
      alignZ *= CLIMB_ALIGN_MAX_SPEED / alignSpeed;
    }
    ctx.body.setLinvel(_setRV(_rv3A, alignX, climbDir * climbSpeed, alignZ), true);

    // Jump dismount
    if (input.jumpPressed) {
      ctx.onLadder = false;
      ctx.motor.setGravityScale(ctx.body, 1);
      ctx.jumpBufferRemaining = 0;
      ctx.remainingAirJumps = ctx.config.maxAirJumps;
      ctx.motor.beginJumpAscent();
      ctx.body.setLinvel(_setRV(_rv3A, lv.x * 0.6, Math.max(ctx.config.jumpForce * 0.8, 3.2), lv.z * 0.6), true);
    }
  }
}
