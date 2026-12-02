import { BlockBrush } from "./BlockBrush";
import type { BrushCategory, BrushDefinition } from "./Brush";
import { DoorFrameBrush } from "./DoorFrameBrush";
import { FloorBrush } from "./FloorBrush";
import { BouncePadBrush, CheckpointBrush, CoinBrush, GoalBrush, SpikesBrush } from "./gameplayBrushes";
import { PillarBrush } from "./PillarBrush";
import { RampBrush } from "./RampBrush";
import { SpawnBrush } from "./SpawnBrush";
import { StairsBrush } from "./StairsBrush";
import {
  BalloonBrush,
  BushBrush,
  ChomperBrush,
  CrateBrush,
  CritterBrush,
  FlowersBrush,
  GateBrush,
  GrassBrush,
  HedgeBrush,
  MushroomBrush,
  PineBrush,
  RockBrush,
  TreeBrush,
} from "./sceneryBrushes";
import { TriggerBrush } from "./TriggerBrush";

/** Every piece the palette offers, in palette order within each category. */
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
  TreeBrush,
  PineBrush,
  BushBrush,
  FlowersBrush,
  GrassBrush,
  RockBrush,
  MushroomBrush,
  CrateBrush,
  HedgeBrush,
  GateBrush,
  BalloonBrush,
  ChomperBrush,
  CritterBrush,
];

/** The palette's tabs, in order. */
export const BRUSH_CATEGORIES: readonly { id: BrushCategory; label: string }[] = [
  { id: "build", label: "Build" },
  { id: "play", label: "Play" },
  { id: "nature", label: "Nature" },
  { id: "props", label: "Props" },
  { id: "creatures", label: "Creatures" },
];

export function brushesIn(category: BrushCategory): BrushDefinition[] {
  return BRUSH_REGISTRY.filter((brush) => (brush.category ?? "build") === category);
}

export function getBrushById(id: string): BrushDefinition | undefined {
  return BRUSH_REGISTRY.find((b) => b.id === id);
}

/** True for pieces that only mark a spot (no collider, hidden while playing). */
export function isMarkerBrush(id: string | undefined): boolean {
  return Boolean(id && getBrushById(id)?.marker);
}
