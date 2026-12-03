import type { AnimationProfile } from "./AnimationProfile";

/**
 * Mannequin mesh, skeleton and a curated clip set merged from the Universal Animation Library
 * 1 + 2 packs (Quaternius, CC0). Rebuild with `npm run assets:models`.
 */
const MANNEQUIN_URL = "./assets/models/characters/mannequin.glb";

export const PLAYER_PROFILE: AnimationProfile = {
  id: "ual-mannequin-player",
  modelUrl: MANNEQUIN_URL,
  animationUrls: [MANNEQUIN_URL],
  appearance: "robot",
  stateMap: {
    idle: { clip: "Idle_Loop", loop: true },
    jump: { clip: "Jump_Start", loop: false },
    air: { clip: "Jump_Loop", loop: true },
    land: { clip: "Jump_Land", loop: false },
    crouch: { clip: "Crouch_Idle_Loop", loop: true },
    interact: { clip: "Interact", loop: false },
    grab: { clip: "Push_Loop", loop: true },
    airJump: { clip: "NinjaJump_Start", loop: false },
    // The packs have no ladder clip: ladderClimb.ts places the hands and feet over a calm stance.
    climb: { clip: "Idle_Loop", loop: true },
    rope: { clip: "NinjaJump_Idle_Loop", loop: true },
  },
  locomotion: {
    walk: "Walk_Loop",
    jog: "Jog_Fwd_Loop",
    sprint: "Sprint_Loop",
    thresholds: [2.0, 4.0],
  },
  crouchLocomotion: {
    idle: "Crouch_Idle_Loop",
    moving: "Crouch_Fwd_Loop",
  },
  carryLocomotion: {
    idle: "Idle_Loop",
    moving: "Walk_Carry_Loop",
  },
  fallbacks: {
    land: "idle",
  },
  deathClip: "Death01",
  celebrateClip: "Dance_Loop",
  idleFidgetClips: ["Idle_FoldArms_Loop", "Yes"],
  throwClip: "OverhandThrow",
  spikeDamageClipCandidates: ["Hit_Chest", "Hit_Head"],
  additiveOneShots: ["OverhandThrow", "Interact", "Hit_Chest", "Hit_Head"],
  animationEvents: {
    OverhandThrow: [{ time: 0.35, event: "release" }],
  },
};

export const NPC_PROFILE: AnimationProfile = {
  id: "ual-mannequin-npc",
  modelUrl: MANNEQUIN_URL,
  animationUrls: [MANNEQUIN_URL],
  appearance: "robot",
  stateMap: {
    idle: { clip: "Idle_Loop", loop: true },
    move: { clip: "Walk_Loop", loop: true },
  },
};
