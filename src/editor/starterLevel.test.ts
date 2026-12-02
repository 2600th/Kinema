import { EventBus } from "@core/EventBus";
import RAPIER from "@dimforge/rapier3d";
import { LevelManager } from "@level/LevelManager";
import { PhysicsWorld } from "@physics/PhysicsWorld";
import { createFindNearestPolyResult, findNearestPoly } from "navcat";
import * as THREE from "three";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { BRUSH_CATEGORIES, brushesIn, getBrushById } from "./brushes/index";
import type { LevelDataV2 } from "./LevelSerializer";
import { createEmptyLevel, createStarterLevel } from "./starterLevel";

async function load(data: LevelDataV2) {
  const manager = new LevelManager(new THREE.Scene(), PhysicsWorld.create(), new EventBus());
  vi.spyOn(manager as any, "addLighting").mockImplementation(() => {});
  await manager.loadFromJSON(data);
  return manager;
}

describe("starter levels", () => {
  let logSpy: ReturnType<typeof vi.spyOn>;

  beforeAll(async () => {
    await (RAPIER as unknown as { init?: () => Promise<void> }).init?.();
  });
  beforeEach(() => {
    logSpy = vi.spyOn(console, "log").mockImplementation(() => {});
  });
  afterEach(() => {
    logSpy.mockRestore();
  });

  it("uses only pieces the palette has, each with its own id and name", () => {
    for (const data of [createStarterLevel(), createEmptyLevel()]) {
      const brushes = data.objects.filter((object) => object.source.type === "brush");
      for (const object of brushes) expect(getBrushById(object.source.brush ?? ""), object.name).toBeDefined();
      expect(new Set(data.objects.map((object) => object.id)).size).toBe(data.objects.length);
      expect(new Set(data.objects.map((object) => object.name)).size).toBe(data.objects.length);
      expect(data.objects.filter((object) => object.spawnTag === "player")).toHaveLength(1);
    }
  });

  it("shows a piece from every tab of the palette, and can be finished", () => {
    const used = new Set(createStarterLevel().objects.map((object) => object.source.brush));
    for (const category of BRUSH_CATEGORIES) {
      expect(
        brushesIn(category.id).some((brush) => used.has(brush.id)),
        category.label,
      ).toBe(true);
    }
    expect(used.has("goal")).toBe(true);
    expect(used.has("checkpoint")).toBe(true);
  });

  it("loads with a pushable crate and ground under every creature", async () => {
    const manager = await load(createStarterLevel());
    const navMesh = manager.buildCustomNavMesh()?.getNavMesh();
    expect(navMesh).toBeTruthy();
    if (!navMesh) return;

    const creatures = [...manager.getMarkers("chomper"), ...manager.getMarkers("critter")];
    expect(creatures.length).toBeGreaterThanOrEqual(3);
    const nearest = createFindNearestPolyResult();
    for (const marker of creatures) {
      const p = marker.position;
      findNearestPoly(nearest, navMesh, [p.x, p.y, p.z], [1.5, 2, 1.5], { passFilter: () => true, getCost: () => 1 });
      expect(nearest.success, `creature at ${p.x}, ${p.z}`).toBe(true);
    }

    const crates = manager.getDynamicBodies().filter((entry) => entry.mesh.userData.grabbable === true);
    expect(crates).toHaveLength(1);
  });

  it("starts the hero at the Spawn piece", async () => {
    const manager = await load(createEmptyLevel());
    const spawn = manager.getSpawnPoint().position;
    expect([spawn.x, spawn.z]).toEqual([0, 6]);
    expect(manager.getMarkers("spawn")).toHaveLength(1);
  });
});
