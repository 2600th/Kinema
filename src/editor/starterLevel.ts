import type { LevelDataV2, SerializedObjectV2 } from "./LevelSerializer";

/**
 * The levels the editor can start from. A new level opens on the starter scene, the way a game
 * engine opens on a sample scene: a small course that already plays from start to goal and
 * shows one of each kind of piece, ready to be moved, copied or deleted. The empty level is
 * just ground and a place to start.
 */

type Vec3 = [number, number, number];

/** How far a piece's origin sits above the surface it stands on, at scale 1. */
const ORIGIN_HEIGHT: Readonly<Record<string, number>> = {
  spawn: 0.4,
  coin: 1.22,
  crate: 0.65,
  hedge: 0.55,
  rock: 0.4,
  balloon: 6,
};

const GROUND_COLOR = "#8bd448";

interface PieceOptions {
  rotationY?: number;
  scale?: Vec3;
  /** Height of the surface the piece stands on (0 is the ground). */
  on?: number;
}

/** Builds the object list, numbering pieces of a kind the way the editor does ("Coin 3"). */
class LevelBuilder {
  readonly objects: SerializedObjectV2[] = [];
  private counts = new Map<string, number>();

  ground(size: number): this {
    this.objects.push({
      id: "ground",
      name: "Ground",
      parentId: null,
      source: { type: "primitive", primitive: "cube" },
      transform: { position: [0, -0.5, 0], rotation: [0, 0, 0], scale: [size, 1, size] },
      physics: { type: "static" },
      material: {
        color: GROUND_COLOR,
        roughness: 0.6,
        metalness: 0,
        emissive: "#000000",
        emissiveIntensity: 0,
        opacity: 1,
      },
    });
    return this;
  }

  /** A solid block `size` metres on each axis, standing on `on` with its centre at x, z. */
  block(label: string, x: number, z: number, size: Vec3, on = 0): this {
    // The Block piece is a 2 m cube at scale 1.
    return this.add("block", label, [x, on + size[1] / 2, z], 0, [size[0] / 2, size[1] / 2, size[2] / 2]);
  }

  piece(brush: string, label: string, x: number, z: number, options: PieceOptions = {}): this {
    const scale = options.scale ?? [1, 1, 1];
    const y = (options.on ?? 0) + (ORIGIN_HEIGHT[brush] ?? 0) * scale[1];
    return this.add(brush, label, [x, y, z], options.rotationY ?? 0, scale);
  }

  private add(brush: string, label: string, position: Vec3, rotationY: number, scale: Vec3): this {
    const count = (this.counts.get(label) ?? 0) + 1;
    this.counts.set(label, count);
    const object: SerializedObjectV2 = {
      id: `${label.toLowerCase().replace(/\s+/g, "-")}-${count}`,
      name: `${label} ${count}`,
      parentId: null,
      source: { type: "brush", brush },
      transform: { position, rotation: [0, rotationY, 0], scale },
      physics: { type: brush === "crate" ? "dynamic" : "static" },
    };
    if (brush === "spawn") object.spawnTag = "player";
    this.objects.push(object);
    return this;
  }
}

function level(name: string, spawn: Vec3, objects: SerializedObjectV2[]): LevelDataV2 {
  const now = new Date().toISOString();
  return {
    version: 2,
    name,
    created: now,
    modified: now,
    spawnPoint: { position: spawn },
    spawnPoints: [{ tag: "player", position: spawn }],
    objects,
  };
}

/** Ground and a Spawn piece: a level that already plays, with nothing else in it. */
export function createEmptyLevel(): LevelDataV2 {
  const builder = new LevelBuilder().ground(24).piece("spawn", "Spawn", 0, 6);
  return level("Untitled", [0, ORIGIN_HEIGHT.spawn, 6], builder.objects);
}

/**
 * A short garden course: through the gate, past the spikes, up a step to the platform with
 * the goal. A crate and a bounce pad give two more ways up; a chomper guards the far corner.
 */
export function createStarterLevel(): LevelDataV2 {
  const builder = new LevelBuilder()
    .ground(32)
    .piece("spawn", "Spawn", 0, 11)
    .piece("gate", "Gate", 0, 8)
    // The way in: a trail of coins past a strip of spikes to the first flag.
    .piece("coin", "Coin", 0, 6)
    .piece("coin", "Coin", 0, 4.5)
    .piece("coin", "Coin", 0, 3)
    .piece("spikes", "Spikes", 3.2, 3.6)
    .piece("checkpoint", "Checkpoint", -2.4, 1.2)
    // The climb: a step, then the platform that holds the goal.
    .block("Step", 0, -1.5, [3, 1, 3])
    .block("Platform", 0, -6, [7, 2, 6])
    .piece("coin", "Coin", 0, -1.5, { on: 1 })
    .piece("coin", "Coin", 0, -4.5, { on: 2 })
    .piece("goal", "Goal", 0, -7.2, { on: 2 })
    // Other ways up: push the crate to the wall, or bounce.
    .piece("crate", "Crate", -5.2, -1.8)
    .piece("bounce", "Bounce", 5.6, -5.4)
    .piece("coin", "Coin", 5.6, -5.4, { on: 3.4 })
    // Life: a chomper behind its hedge, critters by the mushroom.
    .piece("hedge", "Hedge", -8.5, -6.5, { rotationY: Math.PI / 2 })
    .piece("chomper", "Chomper", -11, -9)
    .piece("mushroom", "Mushroom", 9.5, 4.5)
    .piece("critter", "Critter", 8, 7.5)
    .piece("critter", "Critter", 11, 6)
    // Planting around the edges.
    .piece("tree", "Tree", -11.5, 9)
    .piece("tree", "Tree", 12, -10.5, { scale: [1.2, 1.2, 1.2] })
    .piece("pine", "Pine", -12.5, 1.5)
    .piece("pine", "Pine", 12.5, 11.5, { scale: [0.85, 0.85, 0.85] })
    .piece("bush", "Bush", -5.5, 9.5)
    .piece("bush", "Bush", 6.5, 10.5)
    .piece("flowers", "Flowers", -7.5, 5.5)
    .piece("flowers", "Flowers", 4.5, 8.5)
    .piece("grass", "Grass", -9, 8)
    .piece("grass", "Grass", 9.5, 7.5)
    .piece("grass", "Grass", -11, -9.5)
    .piece("rock", "Rock", 10.5, -3)
    .piece("balloon", "Balloon", -13, -15);
  return level("Untitled", [0, ORIGIN_HEIGHT.spawn, 11], builder.objects);
}
