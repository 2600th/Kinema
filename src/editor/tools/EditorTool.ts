import type { PhysicsWorld } from "@physics/PhysicsWorld";
import type * as THREE from "three";
import type { EditorObject } from "../EditorObject";
import type { SerializedObject } from "../LevelSerializer";
import type { SnapGrid } from "../SnapGrid";
import type { TransformGizmo } from "../TransformGizmo";

/** A new piece as a tool describes it; the editor gives it an id and a place in the level. */
export type NewObjectEntry = Omit<SerializedObject, "id" | "parentId">;

export interface EditorToolContext {
  scene: THREE.Scene;
  physicsWorld: PhysicsWorld;
  camera: THREE.Camera;
  canvas: HTMLCanvasElement;
  gizmo: TransformGizmo;
  snapGrid: SnapGrid;
  raycaster: THREE.Raycaster;
  mouse: THREE.Vector2;
  editorObjects: EditorObject[];
  selected: EditorObject | null;
  setSelection(obj: EditorObject | null): void;
  /** Create a piece in the level, record it for undo and select it. */
  placeObject(entry: NewObjectEntry): Promise<EditorObject | null>;
  /** Show a short message to the person editing. */
  notify(text: string): void;
}

export interface EditorTool {
  readonly id: string;
  activate?(ctx: EditorToolContext): void;
  deactivate?(ctx: EditorToolContext): void;
  onPointerDown?(ctx: EditorToolContext, e: MouseEvent): boolean;
  onKeyDown?(ctx: EditorToolContext, e: KeyboardEvent): boolean;
  update?(ctx: EditorToolContext, dt: number): void;
}
