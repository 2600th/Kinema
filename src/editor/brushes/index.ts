import { BlockBrush } from "./BlockBrush";
import type { BrushDefinition } from "./Brush";
import { DoorFrameBrush } from "./DoorFrameBrush";
import { FloorBrush } from "./FloorBrush";
import { BouncePadBrush, CheckpointBrush, CoinBrush, GoalBrush, SpikesBrush } from "./gameplayBrushes";
import { PillarBrush } from "./PillarBrush";
import { RampBrush } from "./RampBrush";
import { SpawnBrush } from "./SpawnBrush";
import { StairsBrush } from "./StairsBrush";
import { TriggerBrush } from "./TriggerBrush";

/** Build pieces first (number keys 1-8), then gameplay pieces. */
export const BRUSH_REGISTRY: BrushDefinition[] = [
  BlockBrush,
  FloorBrush,
  PillarBrush,
  StairsBrush,
  RampBrush,
  DoorFrameBrush,
  SpawnBrush,
  TriggerBrush,
  CoinBrush,
  CheckpointBrush,
  GoalBrush,
  BouncePadBrush,
  SpikesBrush,
];

export function getBrushById(id: string): BrushDefinition | undefined {
  return BRUSH_REGISTRY.find((b) => b.id === id);
}

/** True for pieces that only mark a spot (no collider, hidden while playing). */
export function isMarkerBrush(id: string | undefined): boolean {
  return Boolean(id && getBrushById(id)?.marker);
}
