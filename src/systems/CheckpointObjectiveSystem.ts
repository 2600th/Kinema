import type { PlayerController } from "@character/PlayerController";
import type { EventBus } from "@core/EventBus";
import { ObjectiveManager } from "@core/ObjectiveManager";
import type { RuntimeSystem } from "@core/RuntimeSystem";
import { ADVENTURE_CHECKPOINTS, ADVENTURE_OBJECTIVES, adventureToWorld } from "@level/AdventureLayout";
import { CheckpointManager } from "@level/CheckpointManager";
import type { LevelMarkerSource } from "@level/LevelManager";
import {
  getShowcaseBayTopY,
  getShowcaseStationZ,
  SHOWCASE_COURSE_KEY,
  type ShowcaseStationKey,
} from "@level/ShowcaseLayout";
import type { PhysicsWorld } from "@physics/PhysicsWorld";
import type { RendererManager } from "@renderer/RendererManager";
import * as THREE from "three";

export class CheckpointObjectiveSystem implements RuntimeSystem {
  readonly id = "checkpoint-objective";

  private readonly checkpointManager: CheckpointManager;
  private readonly objectiveManager: ObjectiveManager;
  private unsubs: (() => void)[] = [];

  constructor(
    renderer: RendererManager,
    _physicsWorld: PhysicsWorld,
    private eventBus: EventBus,
    private playerController: PlayerController,
    private markers: LevelMarkerSource,
  ) {
    this.checkpointManager = new CheckpointManager(renderer.scene, playerController, eventBus);
    this.objectiveManager = new ObjectiveManager(eventBus);

    this.unsubs.push(
      this.eventBus.on("interaction:triggered", ({ id }) => {
        if (id === "beacon1") {
          this.objectiveManager.complete("activate-beacon");
        }
      }),
      this.eventBus.on("checkpoint:activated", ({ id, position }) => {
        this.playerController.setRespawnPoint({
          position: new THREE.Vector3(position.x, position.y, position.z),
        });
        this.objectiveManager.complete("reach-checkpoint");
        // On the course a flag ticks off its own objective and any the hero skipped past.
        const reached = ADVENTURE_CHECKPOINTS.find((checkpoint) => checkpoint.id === id)?.objective;
        const upTo = ADVENTURE_OBJECTIVES.findIndex((objective) => objective.id === reached);
        for (let i = 0; i <= upTo; i++) this.objectiveManager.complete(ADVENTURE_OBJECTIVES[i].id);
      }),
    );
  }

  setupLevel(): void {
    this.spawnCheckpoints();
    this.objectiveManager.setObjectives([
      { id: "reach-checkpoint", text: "Reach a checkpoint" },
      { id: "activate-beacon", text: "Activate the beacon" },
    ]);
  }

  /** Only the designed course has checkpoints and objectives of its own; bays have none. */
  setupStation(key: ShowcaseStationKey): void {
    if (key !== SHOWCASE_COURSE_KEY) return;
    const originZ = getShowcaseStationZ(key);
    for (const checkpoint of ADVENTURE_CHECKPOINTS) {
      const world = adventureToWorld(checkpoint.position, originZ);
      this.checkpointManager.addCheckpoint(checkpoint.id, new THREE.Vector3(world.x, world.y + 0.12, world.z), 2.2);
    }
    this.objectiveManager.setObjectives([...ADVENTURE_OBJECTIVES]);
  }

  /** A custom level gets a flag on each Checkpoint piece, and a goal to reach if it has one. */
  setupCustomLevel(): void {
    this.markers.getMarkers("checkpoint").forEach((marker, index) => {
      const position = marker.position.clone().setY(marker.position.y + 0.12);
      this.checkpointManager.addCheckpoint(`custom-checkpoint-${index + 1}`, position, 2.2);
    });
    this.objectiveManager.setObjectives(
      this.markers.getMarkers("goal").length > 0
        ? [{ id: "activate-beacon", text: "Reach the beacon and light it" }]
        : [],
    );
  }

  teardownLevel(): void {
    this.checkpointManager.clear();
    this.objectiveManager.clear();
  }

  fixedUpdate(dt: number): void {
    this.checkpointManager.fixedUpdate(dt);
  }

  private spawnCheckpoints(): void {
    this.checkpointManager.addCheckpoint(
      "showcase-checkpoint",
      new THREE.Vector3(10, getShowcaseBayTopY() + 0.12, getShowcaseStationZ("door")),
      2.2,
    );
  }

  dispose(): void {
    for (const unsub of this.unsubs) unsub();
    this.unsubs.length = 0;
    this.checkpointManager.dispose();
    this.objectiveManager.dispose();
  }
}
