import { EventBus } from "@core/EventBus";
import RAPIER from "@dimforge/rapier3d";
import type { LevelDataV2, SerializedObjectV2 } from "@editor/LevelSerializer";
import { PhysicsWorld } from "@physics/PhysicsWorld";
import * as THREE from "three";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { LevelManager } from "./LevelManager";

function entry(
  id: string,
  brush: string,
  position: [number, number, number],
  extra: Partial<SerializedObjectV2> = {},
): SerializedObjectV2 {
  return {
    id,
    name: id,
    parentId: null,
    source: { type: "brush", brush },
    transform: { position, rotation: [0, 0, 0], scale: [1, 1, 1] },
    physics: { type: "static" },
    ...extra,
  };
}

function level(objects: SerializedObjectV2[]): LevelDataV2 {
  return {
    version: 2,
    name: "Test level",
    created: "2026-01-01T00:00:00.000Z",
    modified: "2026-01-01T00:00:00.000Z",
    spawnPoint: { position: [0, 2, 0] },
    objects,
  };
}

async function load(objects: SerializedObjectV2[]) {
  const scene = new THREE.Scene();
  const physics = PhysicsWorld.create();
  const manager = new LevelManager(scene, physics, new EventBus());
  vi.spyOn(manager as any, "addLighting").mockImplementation(() => {});
  await manager.loadFromJSON(level(objects));
  return { scene, physics, manager };
}

describe("LevelManager custom levels", () => {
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

  it("marks a level loaded from editor data as editable, and nothing else", async () => {
    const { manager } = await load([entry("a", "block", [0, 1, 0])]);
    expect(manager.isCustomLevel()).toBe(true);
    expect(manager.getLevelMeta()).toEqual({ name: "Test level", created: "2026-01-01T00:00:00.000Z" });
    manager.unload();
    expect(manager.isCustomLevel()).toBe(false);
  });

  it("gives a played ramp the same walkable shape it has in the editor", async () => {
    const { manager } = await load([entry("ramp", "ramp", [0, 0, 0]), entry("block", "block", [6, 1, 0])]);
    const [ramp, block] = manager.getLevelObjects();
    expect(manager.getObjectPhysics(ramp)?.collider.shapeType()).toBe(RAPIER.ShapeType.TriMesh);
    expect(manager.getObjectPhysics(block)?.collider.shapeType()).toBe(RAPIER.ShapeType.Cuboid);
  });

  it("reports gameplay markers in world space and hides them for play", async () => {
    const { manager } = await load([
      entry("c1", "coin", [1, 2, 3]),
      entry("c2", "coin", [4, 2, -3]),
      entry("s", "spikes", [0, 0, 5], { transform: { position: [0, 0, 5], rotation: [0, 1, 0], scale: [2, 1, 1] } }),
    ]);
    const coins = manager.getMarkers("coin");
    expect(coins.map((marker) => marker.position.toArray())).toEqual([
      [1, 2, 3],
      [4, 2, -3],
    ]);
    const [spikes] = manager.getMarkers("spikes");
    expect(spikes.rotationY).toBeCloseTo(1);
    expect(spikes.scale.x).toBeCloseTo(2);
    expect(manager.getLevelObjects().every((obj) => !obj.visible)).toBe(true);
    expect(manager.getObjectPhysics(manager.getLevelObjects()[0])).toBeUndefined();

    manager.setMarkersVisible(true);
    expect(manager.getLevelObjects().every((obj) => obj.visible)).toBe(true);
  });

  it("owns pieces the editor adds, so unloading leaves nothing behind", async () => {
    const { scene, physics, manager } = await load([entry("floor", "floor", [0, 0, 0])]);
    const added = await manager.spawnEntry(entry("new", "block", [3, 1, 0]));
    expect(added?.parent).toBe(scene);
    expect(manager.getLevelObjects()).toContain(added);
    expect(physics.world.bodies.len()).toBe(2);

    // Deleted in the editor: gone from the level's objects, but still the level's to free.
    manager.removeLevelObject(added as THREE.Object3D);
    expect(manager.getLevelObjects()).not.toContain(added);

    manager.unload();
    expect(physics.world.bodies.len()).toBe(0);
    expect(physics.world.colliders.len()).toBe(0);
  });

  it("rebuilds an object's collider at its new scale and frees the old one", async () => {
    const { physics, manager } = await load([entry("block", "block", [0, 1, 0])]);
    const [block] = manager.getLevelObjects();
    block.scale.set(3, 1, 1);
    const rebuilt = manager.rebuildObjectPhysics(block, "static");
    expect((rebuilt?.collider.shape as RAPIER.Cuboid | undefined)?.halfExtents.x).toBeCloseTo(3);
    expect(manager.getObjectPhysics(block)).toBe(rebuilt);
    expect(physics.world.bodies.len()).toBe(1);
    expect(physics.world.colliders.len()).toBe(1);
  });

  it("puts dynamic pieces back where they started after a play-test", async () => {
    const { physics, manager } = await load([
      entry("floor", "floor", [0, 0, 0]),
      entry("crate", "block", [0, 6, 0], { physics: { type: "dynamic" } }),
    ]);
    const crate = manager.getLevelObjects()[1];
    const body = manager.getObjectPhysics(crate)?.body as RAPIER.RigidBody;
    for (let i = 0; i < 60; i++) {
      physics.step();
      manager.postPhysicsUpdate(1 / 60);
    }
    manager.update(1 / 60, 1);
    expect(body.translation().y).toBeLessThan(5);
    expect(crate.position.y).toBeLessThan(5);

    manager.resetDynamicBodies();
    expect(body.translation().y).toBeCloseTo(6);
    expect(crate.position.y).toBeCloseTo(6);
    expect(body.linvel().y).toBe(0);
  });

  it("starts the hero above the first player Spawn piece", async () => {
    const { manager } = await load([
      entry("floor", "floor", [0, 0, 0]),
      entry("spawn", "spawn", [5, 0.4, -2], { spawnTag: "player" }),
    ]);
    manager.refreshSpawnPointFromMarkers();
    const spawn = manager.getSpawnPoint().position;
    expect(spawn.x).toBeCloseTo(5);
    expect(spawn.z).toBeCloseTo(-2);
    expect(spawn.y).toBeGreaterThan(0.4);

    // The editor moved the piece: the next play starts from its new place.
    manager.getLevelObjects()[1].position.set(-8, 0.4, 1);
    manager.refreshSpawnPointFromMarkers();
    expect(manager.getSpawnPoint().position.x).toBeCloseTo(-8);
  });
});
