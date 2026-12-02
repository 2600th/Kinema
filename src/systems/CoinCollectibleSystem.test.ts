import { EventBus } from "@core/EventBus";
import { getProceduralCoinPlacements } from "@level/CoinLayout";
import type { LevelMarker } from "@level/LevelManager";
import * as THREE from "three";
import { describe, expect, it, vi } from "vitest";
import { CoinCollectibleSystem, coinPopCurve } from "./CoinCollectibleSystem";

function createSystem() {
  const scene = new THREE.Scene();
  const eventBus = new EventBus();
  const player = {
    isActive: true,
    position: new THREE.Vector3(1000, 1000, 1000),
  };
  const vehicleManager = {
    isActive: vi.fn(() => false),
  };

  // Coin pieces placed in the level editor, as LevelManager reports them.
  const markers: LevelMarker[] = [];
  const markerSource = { getMarkers: (brushId: string) => (brushId === "coin" ? markers : []) };

  const system = new CoinCollectibleSystem(scene, eventBus, player as any, vehicleManager as any, markerSource);
  return { scene, eventBus, player, vehicleManager, markers, system };
}

const marker = (x: number, y: number, z: number): LevelMarker => ({
  id: `m-${x}-${y}-${z}`,
  position: new THREE.Vector3(x, y, z),
  rotationY: 0,
  scale: new THREE.Vector3(1, 1, 1),
});

describe("CoinCollectibleSystem", () => {
  it("puts a coin on every Coin piece of a custom level", () => {
    const { markers, player, system } = createSystem();
    markers.push(marker(2, 1, 0), marker(8, 3, -4));

    system.setupCustomLevel();

    const coins = system.listRemainingCoins();
    expect(coins.map((coin) => coin.position)).toEqual([
      { x: 2, y: 1, z: 0 },
      { x: 8, y: 3, z: -4 },
    ]);
    expect(system.getTotalValue()).toBe(2);

    player.position.set(8, 3, -4);
    system.fixedUpdate(1 / 60);
    system.fixedUpdate(1 / 60);
    expect(system.getCollectedCount()).toBe(1);
    system.dispose();
  });

  it("leaves a custom level without Coin pieces empty", () => {
    const { system } = createSystem();
    system.setupStation("door");
    system.setupCustomLevel();
    expect(system.listRemainingCoins()).toHaveLength(0);
    system.dispose();
  });

  it("resets count to zero when a procedural level is set up", () => {
    const { eventBus, system } = createSystem();
    const changed = vi.fn();
    eventBus.on("collectible:changed", changed);

    system.setupLevel();

    expect(system.getCollectedCount()).toBe(0);
    expect(system.listRemainingCoins()).toHaveLength(getProceduralCoinPlacements().length);
    expect(changed).toHaveBeenLastCalledWith({ count: 0 });
    system.dispose();
  });

  it("collects an overlapping coin exactly once and removes it after the pickup pop", () => {
    const { scene, eventBus, player, system } = createSystem();
    const changed = vi.fn();
    const collected = vi.fn();
    eventBus.on("collectible:changed", changed);
    eventBus.on("collectible:collected", collected);

    system.setupStation("door");
    const [firstCoin] = system.listRemainingCoins();
    expect(firstCoin).toBeDefined();

    const beforeRemaining = system.listRemainingCoins().length;
    player.position.set(firstCoin.position.x, firstCoin.position.y, firstCoin.position.z);

    system.fixedUpdate(1 / 60);
    system.fixedUpdate(1 / 60);

    expect(system.getCollectedCount()).toBe(1);
    expect(system.listRemainingCoins()).toHaveLength(beforeRemaining - 1);
    expect(system.listRemainingCoins().some((coin) => coin.id === firstCoin.id)).toBe(false);
    expect(collected).toHaveBeenCalledTimes(1);
    expect(changed).toHaveBeenLastCalledWith({ count: 1 });
    // The coin pops for a moment before leaving the scene.
    expect(scene.children.some((child) => child.name === "CoinCollectible_1")).toBe(true);
    system.update(0.5, 1);
    expect(scene.children.some((child) => child.name === "CoinCollectible_1")).toBe(false);
    system.dispose();
  });

  it("flies a nearby coin to the hero, and leaves a far one where it is", () => {
    const { player, system } = createSystem();
    system.setupStation("door");
    const [coin] = system.listRemainingCoins();
    const before = system.listRemainingCoins().length;

    // Out of reach of the pickup radius, inside the magnet.
    player.position.set(coin.position.x + 2, coin.position.y, coin.position.z);
    system.fixedUpdate(1 / 60);
    expect(system.listRemainingCoins()).toHaveLength(before);
    for (let i = 0; i < 30; i++) {
      system.update(1 / 60, 1);
      system.fixedUpdate(1 / 60);
    }
    expect(system.getCollectedCount()).toBe(1);

    // Nothing else was near enough to be pulled along.
    for (let i = 0; i < 60; i++) {
      system.update(1 / 60, 1);
      system.fixedUpdate(1 / 60);
    }
    expect(system.getCollectedCount()).toBe(1);
    system.dispose();
  });

  it("skips collection while the player is inactive or seated in a vehicle", () => {
    const { player, vehicleManager, system } = createSystem();
    system.setupStation("vehicles");
    const [firstCoin] = system.listRemainingCoins();
    expect(firstCoin).toBeDefined();

    player.position.set(firstCoin.position.x, firstCoin.position.y, firstCoin.position.z);
    player.isActive = false;
    system.fixedUpdate(1 / 60);
    expect(system.getCollectedCount()).toBe(0);

    player.isActive = true;
    vehicleManager.isActive.mockReturnValue(true);
    system.fixedUpdate(1 / 60);
    expect(system.getCollectedCount()).toBe(0);

    vehicleManager.isActive.mockReturnValue(false);
    system.fixedUpdate(1 / 60);
    expect(system.getCollectedCount()).toBe(1);
    system.dispose();
  });

  it("filters station setup to the requested station subset", () => {
    const { system } = createSystem();

    system.setupStation("steps");

    const remaining = system.listRemainingCoins();
    expect(remaining).toHaveLength(getProceduralCoinPlacements("steps").length);
    expect(remaining.every((coin) => coin.station === "steps")).toBe(true);
    system.dispose();
  });

  it("keeps coin visuals out of Three.js raycast results", () => {
    const { scene, system } = createSystem();
    system.setupStation("vehicles");

    const [firstCoin] = system.listRemainingCoins();
    expect(firstCoin).toBeDefined();

    const raycaster = new THREE.Raycaster(
      new THREE.Vector3(firstCoin.position.x, firstCoin.position.y, firstCoin.position.z - 2),
      new THREE.Vector3(0, 0, 1),
    );
    const hits = raycaster.intersectObjects(scene.children, true);

    expect(hits).toHaveLength(0);
    system.dispose();
  });
});

describe("coinPopCurve", () => {
  it("swells past full size, rises, and shrinks to nothing", () => {
    expect(coinPopCurve(0)).toEqual({ scale: 1, rise: 0 });
    expect(coinPopCurve(0.35).scale).toBeGreaterThan(1.4);
    expect(coinPopCurve(1).scale).toBeCloseTo(0, 6);
    expect(coinPopCurve(1).rise).toBeGreaterThan(coinPopCurve(0.5).rise);
  });
});
