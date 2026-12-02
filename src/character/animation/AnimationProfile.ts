import type { StateId } from "@core/types";

/** Single animation clip binding. */
export interface ClipDef {
  /** Exact clip name in the GLB (e.g. "Jog_Fwd_Loop"). */
  clip: string;
  /** true = LoopRepeat, false = LoopOnce + clampWhenFinished. */
  loop: boolean;
  /** Playback speed multiplier. Default 1.0. */
  timeScale?: number;
}

/** Three-tier speed-based locomotion blend for the 'move' state. */
export interface LocomotionBlend {
  walk: string;
  jog: string;
  sprint: string;
  /** [walkToJog, jogToSprint] transition thresholds in m/s. */
  thresholds: [number, number];
}

/** Binary speed switch: idle clip when stationary, moving clip when speed > 0.1 m/s. */
export interface SpeedSwitch {
  idle: string;
  moving: string;
}

/** Data-driven animation configuration for a character. */
export interface AnimationProfile {
  id: string;
  /** URL to the GLB containing the character mesh. */
  modelUrl: string;
  /**
   * Optional procedural look applied after load. "robot" restyles the UAL mannequin as a
   * wind-up toy robot (see robotRig.ts); omit to keep the GLB's own materials.
   */
  appearance?: "robot";
  /** URLs to GLBs to extract animation clips from (can include modelUrl). */
  animationUrls: string[];
  /** FSM state → clip definition. */
  stateMap: Partial<Record<StateId, ClipDef>>;
  /** Speed-based walk/jog/sprint blend for the 'move' state. */
  locomotion?: LocomotionBlend;
  /** Speed-switch for crouch state (idle vs forward). */
  crouchLocomotion?: SpeedSwitch;
  /** Speed-switch for carry state (idle vs walk-carry). */
  carryLocomotion?: SpeedSwitch;
  /** Fallback chain: if state clip missing, try fallback state's clip. */
  fallbacks?: Partial<Record<StateId, StateId>>;
  /** Optional clip name for one-shot death animation. */
  deathClip?: string;
  /** Optional clip name for one-shot throw animation. */
  throwClip?: string;
  /** Preferred spike-damage reaction clips, in fallback order. */
  spikeDamageClipCandidates?: string[];
  /** Clip names that should play as additive overlays (upper body over locomotion). */
  additiveOneShots?: string[];
  /** Looping clips the hero drifts into when left standing for a while, picked in turn. */
  idleFidgetClips?: string[];
  /** Looping clip for the victory dance when a level is cleared. */
  celebrateClip?: string;
  /** Animation time markers for gameplay events (e.g. throw release, footstep). */
  animationEvents?: Record<string, { time: number; event: string }[]>;
}
