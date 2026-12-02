import { describe, expect, it } from "vitest";
import {
  chomperSpeedFor,
  createChomperBrain,
  DEFAULT_CHOMPER_TUNING,
  pickFleePoint,
  resolveCreatureContact,
  squashChomper,
  stepChomperBrain,
} from "./creatureBrain";

const near = { distanceToPlayer: 4, playerTargetable: true };
const far = { distanceToPlayer: 30, playerTargetable: true };

function advance(brain: ReturnType<typeof createChomperBrain>, senses: typeof near, seconds: number): void {
  for (let t = 0; t < seconds; t += 1 / 60) stepChomperBrain(brain, senses, 1 / 60);
}

describe("chomper brain", () => {
  it("patrols until the player comes into sight, then winds up before chasing", () => {
    const brain = createChomperBrain();
    advance(brain, far, 2);
    expect(brain.mode).toBe("patrol");
    expect(stepChomperBrain(brain, near, 1 / 60)).toBe(true);
    expect(brain.mode).toBe("alert");
    advance(brain, near, DEFAULT_CHOMPER_TUNING.alertSeconds + 0.05);
    expect(brain.mode).toBe("chase");
  });

  it("gives up when the player escapes the leash, then returns to patrol", () => {
    const brain = createChomperBrain();
    advance(brain, near, 1);
    expect(brain.mode).toBe("chase");
    stepChomperBrain(brain, far, 1 / 60);
    expect(brain.mode).toBe("giveUp");
    advance(brain, far, DEFAULT_CHOMPER_TUNING.giveUpSeconds + 0.05);
    expect(brain.mode).toBe("patrol");
  });

  it("stops chasing a player who is not targetable (in a vehicle, off the navmesh)", () => {
    const brain = createChomperBrain();
    advance(brain, near, 1);
    stepChomperBrain(brain, { distanceToPlayer: 2, playerTargetable: false }, 1 / 60);
    expect(brain.mode).toBe("giveUp");
  });

  it("stays flattened for a while after a stomp, then patrols again", () => {
    const brain = createChomperBrain();
    advance(brain, near, 1);
    squashChomper(brain);
    expect(brain.mode).toBe("squashed");
    expect(chomperSpeedFor(brain.mode)).toBe(0);
    advance(brain, near, DEFAULT_CHOMPER_TUNING.squashedSeconds - 0.2);
    expect(brain.mode).toBe("squashed");
    advance(brain, far, 0.3);
    expect(brain.mode).toBe("patrol");
  });

  it("moves faster when chasing than when patrolling", () => {
    expect(chomperSpeedFor("chase")).toBeGreaterThan(chomperSpeedFor("patrol"));
    expect(chomperSpeedFor("alert")).toBe(0);
  });
});

describe("resolveCreatureContact", () => {
  const base = {
    dx: 0.2,
    dz: 0,
    playerRadius: 0.35,
    creatureBaseY: 0,
    creatureHeight: 1,
    creatureRadius: 0.55,
  };

  it("is a stomp when landing on the upper half", () => {
    expect(resolveCreatureContact({ ...base, playerFeetY: 0.9, playerVelocityY: -4 })).toBe("stomp");
  });

  it("is a bump when walking into the creature", () => {
    expect(resolveCreatureContact({ ...base, playerFeetY: 0, playerVelocityY: 0 })).toBe("bump");
  });

  it("is a bump when jumping up into it from the side", () => {
    expect(resolveCreatureContact({ ...base, playerFeetY: 0.7, playerVelocityY: 5 })).toBe("bump");
  });

  it("ignores players out of reach or well above", () => {
    expect(resolveCreatureContact({ ...base, dx: 2, playerFeetY: 0, playerVelocityY: 0 })).toBeNull();
    expect(resolveCreatureContact({ ...base, playerFeetY: 2, playerVelocityY: -3 })).toBeNull();
  });
});

describe("pickFleePoint", () => {
  it("runs away from the player rather than past them", () => {
    const self = { x: 0, z: 0 };
    const player = { x: -3, z: 0 };
    const candidates = [
      { x: -8, z: 0, id: "behind-player" },
      { x: 6, z: 1, id: "away" },
      { x: 0, z: 4, id: "side" },
    ];
    expect(pickFleePoint(candidates, self, player)?.id).toBe("away");
  });

  it("returns null without candidates", () => {
    expect(pickFleePoint([], { x: 0, z: 0 }, { x: 1, z: 0 })).toBeNull();
  });
});
