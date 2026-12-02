import * as THREE from "three";
import { describe, expect, it } from "vitest";
import type { EditorObject } from "../EditorObject";
import type { EditorToolContext } from "./EditorTool";
import { resolvePlacementPoint } from "./placement";

function piece(brush: string, size: [number, number, number], position: [number, number, number]): EditorObject {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(...size), new THREE.MeshBasicMaterial());
  mesh.position.set(...position);
  mesh.updateMatrixWorld(true);
  return {
    id: mesh.uuid,
    name: brush,
    mesh,
    source: { type: "brush", brush },
    transform: { position, rotation: [0, 0, 0], scale: [1, 1, 1] },
  };
}

/** A context whose camera looks from `from` at `at`, with the cursor in the middle of the view. */
function context(objects: EditorObject[], from: [number, number, number], at: [number, number, number]) {
  const camera = new THREE.PerspectiveCamera(50, 16 / 9, 0.1, 1000);
  camera.position.set(...from);
  camera.lookAt(...at);
  camera.updateMatrixWorld(true);
  return {
    camera,
    raycaster: new THREE.Raycaster(),
    mouse: new THREE.Vector2(0, 0),
    editorObjects: objects,
    snapGrid: { enabled: true, positionSnap: 0.5, height: 0 },
  } as unknown as EditorToolContext;
}

describe("resolvePlacementPoint", () => {
  const ground = piece("floor", [20, 1, 20], [0, -0.5, 0]);
  const block = piece("block", [2, 2, 2], [0, 1, 0]);

  it("stands a piece on the ground under the cursor, snapped to the grid", () => {
    const out = new THREE.Vector3();
    expect(resolvePlacementPoint(context([ground], [5.2, 8, 9], [5.2, 0, 3.1]), 1, out)).toBe(true);
    expect(out.x).toBe(5);
    expect(out.y).toBeCloseTo(0);
    expect(out.z).toBe(3);
  });

  it("stacks on the top of another piece", () => {
    const out = new THREE.Vector3();
    expect(resolvePlacementPoint(context([ground, block], [0, 10, 0.5], [0, 2, 0]), 1, out)).toBe(true);
    expect(out.y).toBeCloseTo(2);
  });

  it("stands beside a wall, on the floor, when the cursor is on a side face", () => {
    const out = new THREE.Vector3();
    // Looking level at the block's +z face, one metre up.
    expect(resolvePlacementPoint(context([ground, block], [0, 1, 8], [0, 1, 0]), 1, out)).toBe(true);
    expect(out.y).toBeCloseTo(0);
    expect(out.z).toBeCloseTo(2);
    expect(out.x).toBeCloseTo(0);
  });

  it("does not treat a coin or other marker as a surface", () => {
    const coin = piece("coin", [1, 1, 1], [0, 3, 0]);
    const out = new THREE.Vector3();
    expect(resolvePlacementPoint(context([ground, coin], [0, 10, 0.5], [0, 0, 0]), 1, out)).toBe(true);
    expect(out.y).toBeCloseTo(0);
  });

  it("falls back to the grid over empty space, and gives up when aimed at the sky", () => {
    const out = new THREE.Vector3();
    const down = context([], [3, 6, 3], [3, 0, 3]);
    (down.snapGrid as { height: number }).height = 4;
    expect(resolvePlacementPoint(down, 1, out)).toBe(true);
    expect(out.y).toBeCloseTo(4);
    expect(resolvePlacementPoint(context([], [0, 2, 0], [0, 20, -5]), 1, out)).toBe(false);
  });
});
