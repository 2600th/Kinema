import { EventBus } from "@core/EventBus";
import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { CheckpointManager } from "./CheckpointManager";

describe("CheckpointManager", () => {
  it("activates checkpoint when player enters radius", () => {
    const scene = new THREE.Scene();
    const eventBus = new EventBus();
    const player = { position: new THREE.Vector3(0, 0, 0) };
    const manager = new CheckpointManager(scene, player as any, eventBus);
    const activated: Array<{ id: string; position: { x: number; y: number; z: number } }> = [];
    eventBus.on("checkpoint:activated", (payload) => activated.push(payload));

    manager.addCheckpoint("cp1", new THREE.Vector3(10, 0, 0), 1.5);
    manager.fixedUpdate(1 / 60);
    expect(activated).toHaveLength(0);

    player.position.set(10.4, 0, 0);
    manager.fixedUpdate(1 / 60);
    expect(activated).toHaveLength(1);
    expect(activated[0].id).toBe("cp1");

    manager.fixedUpdate(1 / 60);
    expect(activated).toHaveLength(1);
    manager.dispose();
  });

  it("clears checkpoints between levels and can add them again", () => {
    const scene = new THREE.Scene();
    const eventBus = new EventBus();
    const player = { position: new THREE.Vector3(0, 0, 0) };
    const manager = new CheckpointManager(scene, player as any, eventBus);
    const activated: string[] = [];
    eventBus.on("checkpoint:activated", ({ id }) => activated.push(id));

    manager.addCheckpoint("cp1", new THREE.Vector3(0, 0, 0), 1.5);
    manager.fixedUpdate(1 / 60);
    expect(activated).toEqual(["cp1"]);

    manager.clear();
    expect(scene.children).toHaveLength(0);
    manager.fixedUpdate(1 / 60);
    expect(activated).toEqual(["cp1"]);

    // A fresh level can add the same checkpoint again and it activates anew.
    manager.addCheckpoint("cp1", new THREE.Vector3(0, 0, 0), 1.5);
    expect(scene.children).toHaveLength(1);
    manager.fixedUpdate(1 / 60);
    expect(activated).toEqual(["cp1", "cp1"]);
    manager.dispose();
  });
});
