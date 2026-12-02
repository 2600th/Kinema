import { EventBus } from "@core/EventBus";
import { ObjectiveManager } from "@core/ObjectiveManager";
import * as THREE from "three";
import { describe, expect, it, vi } from "vitest";
import { formatRunTime, LevelClearSystem, rateRun } from "./LevelClearSystem";

describe("LevelClearSystem", () => {
  it("announces the run's numbers once, when the last objective is completed", () => {
    const eventBus = new EventBus();
    const cleared = vi.fn();
    eventBus.on("level:cleared", cleared);
    const system = new LevelClearSystem(eventBus, () => 12);
    const objectives = new ObjectiveManager(eventBus);
    system.setupLevel();
    objectives.setObjectives([
      { id: "a", text: "First" },
      { id: "b", text: "Second" },
    ]);

    for (let i = 0; i < 90; i++) system.fixedUpdate(1 / 60);
    eventBus.emit("collectible:collected", { id: "c", position: new THREE.Vector3(), count: 5, value: 1 });
    eventBus.emit("player:dying", { reason: "fall", outOfHearts: false });
    objectives.complete("a");
    expect(cleared).not.toHaveBeenCalled();

    objectives.complete("b");
    expect(cleared).toHaveBeenCalledTimes(1);
    const stats = cleared.mock.calls[0][0];
    expect(stats).toMatchObject({ coins: 5, totalCoins: 12, falls: 1 });
    expect(stats.seconds).toBeCloseTo(1.5, 5);

    // The clock stops and later tumbles do not count against a finished run.
    system.fixedUpdate(1);
    eventBus.emit("player:dying", { reason: "fall", outOfHearts: false });
    expect(system.getStats()).toMatchObject({ falls: 1 });
    expect(system.getStats().seconds).toBeCloseTo(1.5, 5);
  });

  it("starts from zero on every level", () => {
    const eventBus = new EventBus();
    const system = new LevelClearSystem(eventBus, () => 3);
    system.fixedUpdate(2);
    eventBus.emit("player:dying", { reason: "spike", outOfHearts: true });
    system.setupStation();
    expect(system.getStats()).toEqual({ coins: 0, totalCoins: 3, seconds: 0, falls: 0 });
  });
});

describe("run medals and time", () => {
  it("awards the finish always, coins for a full sweep and flawless for no tumbles", () => {
    const earned = (stats: Parameters<typeof rateRun>[0]) =>
      rateRun(stats)
        .filter((medal) => medal.earned)
        .map((medal) => medal.id);
    expect(earned({ coins: 3, totalCoins: 10, seconds: 60, falls: 2 })).toEqual(["finish"]);
    expect(earned({ coins: 10, totalCoins: 10, seconds: 60, falls: 2 })).toEqual(["finish", "coins"]);
    expect(earned({ coins: 10, totalCoins: 10, seconds: 60, falls: 0 })).toEqual(["finish", "coins", "flawless"]);
    expect(earned({ coins: 0, totalCoins: 0, seconds: 60, falls: 0 })).toEqual(["finish", "flawless"]);
  });

  it("formats run time as minutes and seconds", () => {
    expect(formatRunTime(0)).toBe("0:00");
    expect(formatRunTime(83.4)).toBe("1:23");
    expect(formatRunTime(600)).toBe("10:00");
  });
});
