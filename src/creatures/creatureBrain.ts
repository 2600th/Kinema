/**
 * Pure creature decision logic (no three.js, no navcat), so behaviour is unit-testable and
 * reusable with any movement backend.
 */

export type ChomperMode = "patrol" | "alert" | "chase" | "giveUp" | "squashed";

export interface ChomperTuning {
  /** Player inside this radius is noticed. */
  sightRadius: number;
  /** Chase ends when the player gets farther than this. */
  leashRadius: number;
  /** Wind-up between spotting the player and chasing ("!" pop + hop). */
  alertSeconds: number;
  /** Pause before resuming patrol after losing the player. */
  giveUpSeconds: number;
  /** Time spent flattened after a stomp before popping back up. */
  squashedSeconds: number;
  patrolSpeed: number;
  chaseSpeed: number;
}

export const DEFAULT_CHOMPER_TUNING: Readonly<ChomperTuning> = Object.freeze({
  sightRadius: 7,
  leashRadius: 12,
  alertSeconds: 0.55,
  giveUpSeconds: 1.1,
  squashedSeconds: 4,
  patrolSpeed: 1.5,
  chaseSpeed: 3.6,
});

export interface ChomperBrainState {
  mode: ChomperMode;
  /** Seconds left in timed modes (alert, giveUp, squashed). */
  timer: number;
}

export interface ChomperSenses {
  distanceToPlayer: number;
  /** Player is on foot, active and standing on the creature's navmesh. */
  playerTargetable: boolean;
}

export function createChomperBrain(): ChomperBrainState {
  return { mode: "patrol", timer: 0 };
}

/** Advance the chomper state machine. Returns true when the mode changed this step. */
export function stepChomperBrain(
  state: ChomperBrainState,
  senses: ChomperSenses,
  dt: number,
  tuning: ChomperTuning = DEFAULT_CHOMPER_TUNING,
): boolean {
  const previous = state.mode;
  const canSee = senses.playerTargetable && senses.distanceToPlayer <= tuning.sightRadius;
  switch (state.mode) {
    case "patrol":
      if (canSee) enter(state, "alert", tuning.alertSeconds);
      break;
    case "alert":
      state.timer -= dt;
      if (!senses.playerTargetable) enter(state, "giveUp", tuning.giveUpSeconds);
      else if (state.timer <= 0) enter(state, "chase", 0);
      break;
    case "chase":
      if (!senses.playerTargetable || senses.distanceToPlayer > tuning.leashRadius) {
        enter(state, "giveUp", tuning.giveUpSeconds);
      }
      break;
    case "giveUp":
      state.timer -= dt;
      if (canSee && senses.distanceToPlayer <= tuning.sightRadius * 0.7) enter(state, "chase", 0);
      else if (state.timer <= 0) enter(state, "patrol", 0);
      break;
    case "squashed":
      state.timer -= dt;
      if (state.timer <= 0) enter(state, "patrol", 0);
      break;
  }
  return state.mode !== previous;
}

/** Flatten the chomper (stomped). */
export function squashChomper(state: ChomperBrainState, tuning: ChomperTuning = DEFAULT_CHOMPER_TUNING): void {
  enter(state, "squashed", tuning.squashedSeconds);
}

function enter(state: ChomperBrainState, mode: ChomperMode, timer: number): void {
  state.mode = mode;
  state.timer = timer;
}

export function chomperSpeedFor(mode: ChomperMode, tuning: ChomperTuning = DEFAULT_CHOMPER_TUNING): number {
  if (mode === "chase") return tuning.chaseSpeed;
  if (mode === "patrol") return tuning.patrolSpeed;
  return 0;
}

export interface CreatureContactInput {
  /** Player position minus creature position, horizontal. */
  dx: number;
  dz: number;
  playerFeetY: number;
  playerVelocityY: number;
  playerRadius: number;
  creatureBaseY: number;
  creatureHeight: number;
  creatureRadius: number;
}

export type CreatureContact = "stomp" | "bump" | null;

/**
 * Classify a player/creature overlap: landing on the upper half while not rising is a stomp,
 * any other overlap is a bump (damage for enemies, a nudge for critters).
 */
export function resolveCreatureContact(input: CreatureContactInput): CreatureContact {
  const reach = input.creatureRadius + input.playerRadius;
  if (input.dx * input.dx + input.dz * input.dz > reach * reach) return null;
  const top = input.creatureBaseY + input.creatureHeight;
  if (input.playerFeetY > top + 0.25 || input.playerFeetY < input.creatureBaseY - 0.3) return null;
  if (input.playerVelocityY <= 0.5 && input.playerFeetY >= input.creatureBaseY + input.creatureHeight * 0.5) {
    return "stomp";
  }
  return "bump";
}

export interface PointXZ {
  x: number;
  z: number;
}

/**
 * Pick the flee destination for a critter: the candidate that ends up farthest from the
 * player, penalising points that require running past the player to reach.
 */
export function pickFleePoint<T extends PointXZ>(candidates: readonly T[], self: PointXZ, player: PointXZ): T | null {
  let best: T | null = null;
  let bestScore = -Infinity;
  const awayX = self.x - player.x;
  const awayZ = self.z - player.z;
  const awayLen = Math.hypot(awayX, awayZ) || 1;
  for (const c of candidates) {
    const distFromPlayer = Math.hypot(c.x - player.x, c.z - player.z);
    const toX = c.x - self.x;
    const toZ = c.z - self.z;
    const toLen = Math.hypot(toX, toZ) || 1;
    // +1 when the run heads straight away from the player, -1 when it heads at them.
    const alignment = (toX * awayX + toZ * awayZ) / (toLen * awayLen);
    const score = distFromPlayer + alignment * 3;
    if (score > bestScore) {
      bestScore = score;
      best = c;
    }
  }
  return best;
}
