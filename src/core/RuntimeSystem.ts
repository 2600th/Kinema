import type { ShowcaseStationKey } from "@level/ShowcaseLayout";
import type { Disposable } from "./types";

/**
 * Interface for game subsystems registered with Game.
 * Game calls exactly one setup hook per load: `setupLevel` for the procedural showcase,
 * `setupStation` for a single `?station=` bay, `setupCustomLevel` for editor/saved levels.
 */
export interface RuntimeSystem extends Disposable {
  readonly id: string;
  setupLevel?(): void;
  setupStation?(key: ShowcaseStationKey): void;
  setupCustomLevel?(): void;
  teardownLevel?(): void;
  fixedUpdate?(dt: number): void;
  postPhysicsUpdate?(dt: number): void;
  update?(dt: number, alpha: number): void;
}
