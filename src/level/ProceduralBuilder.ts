import { COLLISION_GROUP_WORLD } from "@core/constants";
import type { SpawnPointData } from "@core/types";
import RAPIER from "@dimforge/rapier3d";
import {
  ADVENTURE_BALLOONS,
  ADVENTURE_CRATE,
  ADVENTURE_GARDEN_CENTER,
  ADVENTURE_GATES,
  ADVENTURE_LADDER,
  ADVENTURE_PLATFORMS,
  ADVENTURE_RAMP,
  ADVENTURE_SCENERY,
  ADVENTURE_SECRET_ISLAND,
  ADVENTURE_SIGNS,
  ADVENTURE_TRAMPOLINES,
  ADVENTURE_TUNNEL,
  type AdventurePlatform,
  adventureToWorld,
  type CourseVec,
} from "@level/AdventureLayout";
import { GrassEffect } from "@level/GrassEffect";
import { createBush, createFlower, createRock, createTree, scatterProps } from "@level/ProceduralProps";
import {
  getShowcaseBayTopY,
  getShowcaseStationZ,
  SHOWCASE_COURSE_KEY,
  SHOWCASE_ENTRANCE_START_Z,
  SHOWCASE_LAYOUT,
  SHOWCASE_STATION_ORDER,
  type ShowcaseBayKey,
  type ShowcaseStationKey,
  STATION_SPAWN_OVERRIDES,
} from "@level/ShowcaseLayout";
import { SparkleParticles } from "@level/SparkleParticles";
import {
  createBalloon,
  createFlowerPatch,
  createBush as createGardenBush,
  createGate,
  createIslandRim,
  createIslandUnderside,
  createPineTree,
  createRoundTree,
} from "@level/style/gardenKit";
import { createToyboxClouds } from "@level/style/ToyboxClouds";
import { createToyboxIslands } from "@level/style/ToyboxIslands";
import { applyBoxProjectedUVs, createToyMaterial, TOY_PALETTE } from "@level/style/toyStyle";
import { NavDebugOverlay } from "@navigation/NavDebugOverlay";
import { NavMeshManager } from "@navigation/NavMeshManager";
import { ColliderFactory } from "@physics/ColliderFactory";
import type { PhysicsWorld } from "@physics/PhysicsWorld";
import * as THREE from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

// ---------------------------------------------------------------------------
// Result type returned to LevelManager after a procedural build.
// ---------------------------------------------------------------------------

export interface MovingPlatformEntry {
  mesh: THREE.Mesh;
  body: RAPIER.RigidBody;
  base: THREE.Vector3;
  mode: "x" | "y" | "rotateY" | "rotateX" | "xy" | "yRotate";
  speed: number;
  amplitude: number;
  rotationOffset: THREE.Euler;
  lastPosition: THREE.Vector3;
  lastRotX: number;
  lastRotY: number;
  linearVelocity: THREE.Vector3;
  angularVelocity: THREE.Vector3;
}

export interface FloatingPlatformEntry {
  mesh: THREE.Mesh;
  body: RAPIER.RigidBody;
  rayLength: number;
  floatingDistance: number;
  springK: number;
  dampingC: number;
  moveRangeMinX?: number;
  moveRangeMaxX?: number;
  moveSpeedX?: number;
  moveDirectionX?: number;
  moveAccelX?: number;
}

export interface DynamicBodyEntry {
  mesh: THREE.Object3D;
  body: RAPIER.RigidBody;
  prevPos: THREE.Vector3;
  currPos: THREE.Vector3;
  prevQuat: THREE.Quaternion;
  currQuat: THREE.Quaternion;
  hasPose: boolean;
}

export interface AnimatedMaterialEntry {
  mat: THREE.MeshStandardMaterial;
  baseIntensity: number;
  speed: number;
}

export interface DustMoteEntry {
  sprite: THREE.Sprite;
  origin: THREE.Vector3;
  speed: number;
  phase: number;
}

export interface ProceduralBuildResult {
  meshes: THREE.Object3D[];
  colliders: RAPIER.Collider[];
  bodies: RAPIER.RigidBody[];
  movingPlatforms: MovingPlatformEntry[];
  floatingPlatforms: FloatingPlatformEntry[];
  dynamicBodies: DynamicBodyEntry[];
  ladderZones: THREE.Box3[];
  animatedMaterials: AnimatedMaterialEntry[];
  dustMotes: DustMoteEntry[];
  sparkleParticles: SparkleParticles | null;
  vfxLightningLight: THREE.PointLight | null;
  spawnPoint: SpawnPointData;
  navMeshManager: NavMeshManager | null;
  navDebugOverlay: NavDebugOverlay | null;
  vfxDisposeCallbacks: Array<() => void>;
  vfxUpdateCallbacks: Array<(dt: number) => void>;
}

/**
 * Builds the procedural showcase corridor level.
 *
 * Extracted from LevelManager to keep that class focused on orchestration
 * (loading, unloading, runtime updates) while this class owns geometry creation.
 */
/** Sign fonts match the UI theme (src/ui/theme.css); fall back to rounded system fonts. */
const SIGN_FONT_DISPLAY = '"Fredoka Variable", "Arial Rounded MT Bold", "Segoe UI", sans-serif';
const SIGN_FONT_BODY = '"Nunito Variable", "Segoe UI", Arial, sans-serif';

/** Canvas text never triggers webfont downloads, so request the sign fonts before drawing. */
/**
 * Rectangular band that hugs the outside of a width x length footprint: four thin strips,
 * `thickness` proud of each side face and `height` tall, merged into one geometry.
 */
function createRimBandGeometry(width: number, length: number, thickness: number, height: number): THREE.BufferGeometry {
  const strips = [
    new THREE.BoxGeometry(width + thickness * 2, height, thickness).translate(0, 0, length / 2 + thickness / 2),
    new THREE.BoxGeometry(width + thickness * 2, height, thickness).translate(0, 0, -length / 2 - thickness / 2),
    new THREE.BoxGeometry(thickness, height, length).translate(width / 2 + thickness / 2, 0, 0),
    new THREE.BoxGeometry(thickness, height, length).translate(-width / 2 - thickness / 2, 0, 0),
  ];
  const merged = mergeGeometries(strips);
  for (const strip of strips) strip.dispose();
  return merged ?? new THREE.BoxGeometry(width, height, length);
}

async function loadSignFonts(): Promise<void> {
  if (typeof document === "undefined" || !document.fonts) return;
  await Promise.all([
    document.fonts.load(`700 84px ${SIGN_FONT_DISPLAY}`),
    document.fonts.load(`700 44px ${SIGN_FONT_BODY}`),
  ]).catch(() => undefined);
}

export class ProceduralBuilder {
  private static sectionLabelTextureTemplates = new Map<string, THREE.CanvasTexture>();

  // Accumulator arrays populated during build and returned as ProceduralBuildResult.
  private meshes: THREE.Object3D[] = [];
  private colliders: RAPIER.Collider[] = [];
  private bodies: RAPIER.RigidBody[] = [];
  private movingPlatformsArr: MovingPlatformEntry[] = [];
  private floatingPlatformsArr: FloatingPlatformEntry[] = [];
  private dynamicBodiesArr: DynamicBodyEntry[] = [];
  private ladderZonesArr: THREE.Box3[] = [];
  private animatedMaterialsArr: AnimatedMaterialEntry[] = [];
  private dustMotesArr: DustMoteEntry[] = [];
  private vfxLightningLightRef: THREE.PointLight | null = null;
  private vfxDisposeCallbacks: Array<() => void> = [];
  private vfxUpdateCallbacks: Array<(dt: number) => void> = [];
  private spawnPointData: SpawnPointData = { position: new THREE.Vector3(0, 2, 0) };
  private navMeshManagerRef: NavMeshManager | null = null;
  private navDebugOverlayRef: NavDebugOverlay | null = null;

  private colliderFactory: ColliderFactory;

  constructor(
    private scene: THREE.Scene,
    private physicsWorld: PhysicsWorld,
    private maxAnisotropy: number,
    private loadGenerationRef: { value: number },
    private stationFilterKey: ShowcaseStationKey | null,
    private supportsAdvancedGpuEffects = true,
  ) {
    this.colliderFactory = new ColliderFactory(physicsWorld);
  }

  /** Yield control to the browser so CSS animations can paint a frame. */
  private yield(): Promise<void> {
    return new Promise((r) => setTimeout(r, 0));
  }

  private progressCallback?: (progress: number) => void;

  /** Yield + report progress (0-1) to the loading screen. */
  private async yieldProgress(progress: number): Promise<void> {
    this.progressCallback?.(progress);
    await this.yield();
  }

  /** Build the procedural showcase corridor and return all created resources. */
  async build(onProgress?: (progress: number) => void): Promise<void> {
    this.progressCallback = onProgress;
    onProgress?.(0.05);
    await loadSignFonts();
    // ── Toy-box palette: glossy painted plastic, bevelled tiles on walkable floors ──
    const tileOptions = { tiled: true, maxAnisotropy: this.maxAnisotropy } as const;
    const floorMat = createToyMaterial(TOY_PALETTE.cream, { ...tileOptions, roughness: 0.5 });
    const baseRockMat = createToyMaterial(TOY_PALETTE.rock, { roughness: 0.7 });
    const stepMat = createToyMaterial(TOY_PALETTE.sky, { roughness: 0.38 });
    const slopeMat = createToyMaterial(TOY_PALETTE.lime, { roughness: 0.4 });
    const obstacleMat = createToyMaterial(TOY_PALETTE.coral, { roughness: 0.36 });
    const kinematicPlatformMat = createToyMaterial(TOY_PALETTE.sunny, { roughness: 0.34 });
    const floatingPlatformMat = createToyMaterial(TOY_PALETTE.teal, { roughness: 0.36 });
    const fallbackGrassMat = this.supportsAdvancedGpuEffects
      ? null
      : new THREE.MeshStandardMaterial({
          color: 0x3f9651,
          roughness: 0.92,
          metalness: 0.0,
          emissive: 0x112411,
          emissiveIntensity: 0.1,
        });

    // Station filter: when set, only build the target station + a minimal floor.
    const buildAll = this.stationFilterKey === null;
    const isTarget = (key: ShowcaseStationKey): boolean => buildAll || this.stationFilterKey === key;
    // The vehicles station gets a wide kerbed arena: a car at full speed crosses 30 m in a second.
    const vehicleArena = this.stationFilterKey === "vehicles";
    // The designed course brings its own islands: no station floor, bay pedestal or lamp.
    const course = this.stationFilterKey === SHOWCASE_COURSE_KEY;
    const stationFloorSize = vehicleArena ? new THREE.Vector3(84, 1, 72) : new THREE.Vector3(60, 1, 30);

    if (!buildAll && !course) {
      // Minimal floor so the player doesn't fall through
      const stationZ = getShowcaseStationZ(this.stationFilterKey!);
      const stationFloor = new THREE.Mesh(
        applyBoxProjectedUVs(new THREE.BoxGeometry(stationFloorSize.x, stationFloorSize.y, stationFloorSize.z), 2),
        floorMat,
      );
      stationFloor.position.set(0, -1.5, stationZ);
      stationFloor.name = "StationFloor_col";
      stationFloor.receiveShadow = true;
      this.scene.add(stationFloor);
      this.meshes.push(stationFloor);
      this.colliders.push(this.colliderFactory.createFixedCuboid(stationFloor.position, stationFloorSize, 0.7));
      if (vehicleArena) {
        this.createArenaKerb(new THREE.Vector3(0, -1, stationZ), stationFloorSize.x / 2, stationFloorSize.z / 2);
      }
    }

    // Broad floor
    if (buildAll) {
      const floorSize = new THREE.Vector3(SHOWCASE_LAYOUT.hall.width, 5, SHOWCASE_LAYOUT.hall.length);
      const floor = new THREE.Mesh(new THREE.BoxGeometry(floorSize.x, floorSize.y, floorSize.z), baseRockMat);
      // WHY: The showcase hall floor surface sits at y=-1.0. If the broad floor
      // also has its top face at y=-1.0, the two coplanar surfaces z-fight and
      // the grid flickers. Keep the broad floor below the hall floor plane.
      floor.position.set(0, -4.0, 0);
      floor.name = "Floor_col";
      floor.receiveShadow = true;
      this.scene.add(floor);
      this.meshes.push(floor);
      this.colliders.push(this.colliderFactory.createFixedCuboid(floor.position, floorSize, 0.7));
    } // end buildAll broad floor

    await this.yieldProgress(0.1);

    // === Showcase corridor (inspired by Unity/Unreal sample bays) ===
    // Centered at world origin and used for *all* features (old + new).
    const showcaseCenterZ = SHOWCASE_LAYOUT.centerZ;
    const hallWidth = SHOWCASE_LAYOUT.hall.width;
    const hallLength = SHOWCASE_LAYOUT.hall.length;
    const bayWidth = hallWidth - SHOWCASE_LAYOUT.bay.widthInset;
    const bayLength = SHOWCASE_LAYOUT.bay.pedestalLength;
    const bayPedestalY = SHOWCASE_LAYOUT.bay.pedestalY;
    const bayPedestalHeight = SHOWCASE_LAYOUT.bay.pedestalHeight;
    const bayTopY = getShowcaseBayTopY();
    // Walkway floor: the same cream tiles as the station floors, 2 m per tile.
    const hallFloorMat = floorMat;
    // (Walls removed — open-air design. hallWallMat no longer needed.)
    // Bay material is now per-station themed (see stationColors array below).

    // Walls removed — open-air floating walkway design.

    // Corridor structure (skip in single-station mode)
    if (buildAll) {
      const hallFloorSize = new THREE.Vector3(hallWidth, 0.6, hallLength);
      const hallFloor = new THREE.Mesh(
        applyBoxProjectedUVs(new THREE.BoxGeometry(hallFloorSize.x, hallFloorSize.y, hallFloorSize.z), 2),
        hallFloorMat,
      );
      hallFloor.position.set(0, -1.3, showcaseCenterZ);
      hallFloor.name = "ShowcaseFloor_col";
      hallFloor.receiveShadow = true;
      this.scene.add(hallFloor);
      this.meshes.push(hallFloor);
      this.colliders.push(this.colliderFactory.createFixedCuboid(hallFloor.position, hallFloorSize, 0.7));

      const boundaryWallMat = new THREE.MeshStandardMaterial({
        color: 0x7b8aa5,
        roughness: 0.45,
        metalness: 0.08,
      });
      const boundaryWallSize = new THREE.Vector3(0.5, 0.7, hallLength);
      const boundaryEndWallSize = new THREE.Vector3(
        hallWidth - boundaryWallSize.x * 2,
        boundaryWallSize.y,
        boundaryWallSize.x,
      );
      const boundaryWallY = -1.0 + boundaryWallSize.y * 0.5;
      const boundaryEndWallZ = hallLength * 0.5 - boundaryEndWallSize.z * 0.5;
      this.createFixedStaticBox(
        "ShowcaseBoundaryWall_L",
        boundaryWallSize,
        new THREE.Vector3(-hallWidth * 0.5 + boundaryWallSize.x * 0.5, boundaryWallY, showcaseCenterZ),
        new THREE.Euler(),
        boundaryWallMat,
        "showcase-boundary",
      );
      this.createFixedStaticBox(
        "ShowcaseBoundaryWall_R",
        boundaryWallSize,
        new THREE.Vector3(hallWidth * 0.5 - boundaryWallSize.x * 0.5, boundaryWallY, showcaseCenterZ),
        new THREE.Euler(),
        boundaryWallMat,
        "showcase-boundary",
      );
      this.createFixedStaticBox(
        "ShowcaseBoundaryWall_Entrance",
        boundaryEndWallSize,
        new THREE.Vector3(0, boundaryWallY, showcaseCenterZ + boundaryEndWallZ),
        new THREE.Euler(),
        boundaryWallMat,
        "showcase-boundary",
      );
      this.createFixedStaticBox(
        "ShowcaseBoundaryWall_End",
        boundaryEndWallSize,
        new THREE.Vector3(0, boundaryWallY, showcaseCenterZ - boundaryEndWallZ),
        new THREE.Euler(),
        boundaryWallMat,
        "showcase-boundary",
      );

      // ── Floating sparkle particles throughout the corridor ──
      const sparkles = new SparkleParticles({
        count: 400,
        areaWidth: hallWidth - 4,
        areaHeight: 14,
        areaDepth: hallLength - 20,
        position: new THREE.Vector3(0, 6, showcaseCenterZ),
      });
      this.scene.add(sparkles.points);
      this.meshes.push(sparkles.points);
      // Store sparkles for update in fixedUpdate
      (this as unknown as { _sparkles?: SparkleParticles })._sparkles = sparkles;
    } // end buildAll corridor structure

    await this.yieldProgress(0.2);

    // ── Per-station candy palette (order matches SHOWCASE_STATION_ORDER) ──
    const stationColors: number[] = [
      TOY_PALETTE.sky, // steps
      TOY_PALETTE.lime, // slopes
      TOY_PALETTE.sunny, // movement
      TOY_PALETTE.bubblegum, // doubleJump
      TOY_PALETTE.aqua, // grab
      TOY_PALETTE.tangerine, // throw
      TOY_PALETTE.lilac, // door
      TOY_PALETTE.coral, // vehicles
      TOY_PALETTE.teal, // platformsMoving
      TOY_PALETTE.berry, // platformsPhysics
      TOY_PALETTE.mint, // materials
      TOY_PALETTE.grape, // vfx
      TOY_PALETTE.peach, // navigation
      TOY_PALETTE.lemon, // portals
    ];

    // Bay pedestals: all in normal mode, single target in station mode.
    const stationKeys: ShowcaseBayKey[] = buildAll
      ? SHOWCASE_STATION_ORDER
      : this.stationFilterKey && this.stationFilterKey !== SHOWCASE_COURSE_KEY
        ? [this.stationFilterKey]
        : [];
    const bayZ = stationKeys.map((k) => getShowcaseStationZ(k));
    for (let i = 0; i < bayZ.length; i++) {
      const z = bayZ[i];
      if (i > 0 && i % 2 === 0) await this.yieldProgress(0.25 + (i / bayZ.length) * 0.15);
      // Per-station colored pedestal — MeshPhysicalMaterial with clearcoat for premium plastic.
      const stationColorIdx = SHOWCASE_STATION_ORDER.indexOf(stationKeys[i] ?? stationKeys[0]);
      const stationColor = stationColors[stationColorIdx] ?? 0xe8ecf4;
      const stationBayMat = createToyMaterial(stationColor, { ...tileOptions, roughness: 0.44 });
      // Rounded box for soft toy-like edges that catch specular highlights; 1 m tiles on top.
      const pedestal = new THREE.Mesh(
        applyBoxProjectedUVs(new RoundedBoxGeometry(bayWidth, bayPedestalHeight, bayLength, 4, 0.06), 1),
        stationBayMat,
      );
      pedestal.position.set(0, bayPedestalY, z);
      pedestal.receiveShadow = true;
      pedestal.name = `ShowcaseBay${i}_col`;
      this.scene.add(pedestal);
      this.meshes.push(pedestal);
      pedestal.updateWorldMatrix(true, false);
      this.colliders.push(this.colliderFactory.createTrimesh(pedestal));
      this.createBayAccessRamps(z, bayWidth, bayTopY, stationColor);

      // Glowing trim band wrapped around the pedestal's outer rim (a ring, not a slab, so the
      // tiled top stays visible). One merged geometry per bay keeps it a single draw call.
      const accentMat = new THREE.MeshStandardMaterial({
        color: 0x000000,
        emissive: stationColor,
        emissiveIntensity: 1.6,
        roughness: 0.3,
        metalness: 0.0,
      });
      const accentRing = new THREE.Mesh(createRimBandGeometry(bayWidth, bayLength, 0.1, 0.09), accentMat);
      accentRing.position.set(0, bayTopY - 0.05, z);
      accentRing.name = `ShowcaseBayAccent${i}`;
      this.scene.add(accentRing);
      this.meshes.push(accentRing);

      // Add grass + organic props on green-themed stations.
      // Props are placed on the OUTER EDGES of the pedestal to avoid overlapping
      // station obstacles (steps, slopes, etc.) which occupy the center.
      if (buildAll && (stationColorIdx === 1 || stationColorIdx === 10 || stationColorIdx === 12)) {
        // Grass only on outer edges — two side strips, not full center.
        const edgeDepth = 3;
        for (const side of [-1, 1]) {
          const stripPosition = new THREE.Vector3(0, bayTopY + 0.01, z + side * (bayLength / 2 - edgeDepth / 2 - 0.5));
          if (this.supportsAdvancedGpuEffects) {
            const grass = new GrassEffect({
              width: bayWidth - 6,
              depth: edgeDepth,
              bladeCount: 400,
              bladeHeight: 0.35,
              bladeWidth: 0.06,
              position: stripPosition,
              windSpeed: 1.2,
              windStrength: 0.2,
            });
            this.scene.add(grass.mesh);
            this.meshes.push(grass.mesh);
          } else {
            const grassStrip = new THREE.Mesh(
              new THREE.BoxGeometry(bayWidth - 6, 0.08, edgeDepth),
              fallbackGrassMat ?? undefined,
            );
            grassStrip.position.copy(stripPosition);
            grassStrip.position.y = bayTopY + 0.04;
            grassStrip.castShadow = false;
            grassStrip.receiveShadow = true;
            grassStrip.name = side < 0 ? "ShowcaseGrassStrip_Back" : "ShowcaseGrassStrip_Front";
            this.scene.add(grassStrip);
            this.meshes.push(grassStrip);
          }
        }

        // Bushes along the LEFT and RIGHT edges only (high |X|), avoiding center obstacles.
        for (const xSide of [-1, 1]) {
          const bushes = scatterProps(
            () => createBush(0.7, 0x3daa5f),
            3,
            8,
            bayLength - 4,
            new THREE.Vector3(xSide * (bayWidth / 2 - 6), bayTopY + 0.2, z),
            { minScale: 0.5, maxScale: 1.0 },
          );
          this.scene.add(bushes);
          this.meshes.push(bushes);
        }

        // Trees at the far corners only (high |X| AND |Z|).
        const treePositions = [
          new THREE.Vector3(-bayWidth / 2 + 5, bayTopY, z + bayLength / 2 - 2),
          new THREE.Vector3(bayWidth / 2 - 5, bayTopY, z - bayLength / 2 + 2),
        ];
        for (const tPos of treePositions) {
          const tree = createTree(2.0, 0x28a745, 0x8b6914);
          tree.position.copy(tPos);
          const s = 0.7 + Math.random() * 0.3;
          tree.scale.setScalar(s);
          this.scene.add(tree);
          this.meshes.push(tree as unknown as THREE.Object3D);
        }

        // Flowers along the front edge strip only.
        const flowers = scatterProps(
          () => createFlower(0.4, [0xff69b4, 0xffcc00, 0xff6b6b, 0x69b4ff][Math.floor(Math.random() * 4)]),
          8,
          bayWidth - 10,
          2,
          new THREE.Vector3(0, bayTopY, z + bayLength / 2 - 1.5),
          { minScale: 0.5, maxScale: 0.9 },
        );
        this.scene.add(flowers);
        this.meshes.push(flowers);
      }

      // Rocks on non-green stations — placed at far corners, not edges.
      if (buildAll && stationColorIdx !== 1 && stationColorIdx !== 10 && stationColorIdx !== 12) {
        const rockPositions = [
          new THREE.Vector3(-bayWidth / 2 + 4, bayTopY + 0.08, z + bayLength / 2 - 2),
          new THREE.Vector3(bayWidth / 2 - 4, bayTopY + 0.08, z - bayLength / 2 + 2),
        ];
        for (const rPos of rockPositions) {
          const rock = createRock(0.35, [0xaab2bd, 0x95a5a6, 0x7f8c8d][Math.floor(Math.random() * 3)]);
          rock.position.copy(rPos);
          rock.rotation.y = Math.random() * Math.PI * 2;
          this.scene.add(rock);
          this.meshes.push(rock);
        }
      }
    }

    await this.yieldProgress(0.4);

    // Open-air corridor: no ceiling panels. Use low-height lamp posts instead
    // for per-station accent lighting that doesn't float in the sky.
    for (let i = 0; i < bayZ.length; i++) {
      const z = bayZ[i];
      const stationColorIdx = SHOWCASE_STATION_ORDER.indexOf(stationKeys[i] ?? stationKeys[0]);
      const stationColor = stationColors[stationColorIdx] ?? 0xffffff;

      // Low lamp post at each station — sits on the pedestal edge.
      const postMat = new THREE.MeshStandardMaterial({ color: 0x606878, roughness: 0.4, metalness: 0.3 });
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 3.5, 8), postMat);
      post.position.set(-bayWidth / 2 + 2, bayTopY + 1.75, z);
      post.castShadow = true;
      post.name = `StationLamp${i}`;
      this.scene.add(post);
      this.meshes.push(post);

      // Glowing lamp head — emissive + bloom stands in for a real light (no per-pixel light cost).
      const lampMat = new THREE.MeshStandardMaterial({
        color: stationColor,
        emissive: stationColor,
        emissiveIntensity: 2.6,
        roughness: 0.1,
      });
      const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.25, 12, 12), lampMat);
      lamp.position.set(-bayWidth / 2 + 2, bayTopY + 3.7, z);
      lamp.name = `StationLampHead${i}`;
      this.scene.add(lamp);
      this.meshes.push(lamp);
    }

    // Spawn point: near corridor entrance in full mode, near target station in station mode.
    if (buildAll) {
      this.spawnPointData = {
        position: new THREE.Vector3(0, 2, showcaseCenterZ + SHOWCASE_ENTRANCE_START_Z),
        rotation: new THREE.Euler(0, Math.PI, 0),
      };
    } else {
      const targetZ = getShowcaseStationZ(this.stationFilterKey!);
      const override = STATION_SPAWN_OVERRIDES[this.stationFilterKey!];
      const ox = override?.offset?.[0] ?? 0;
      const oy = override?.offset?.[1] ?? 0;
      const oz = override?.offset?.[2] ?? 0;
      const rot = override?.rotation
        ? new THREE.Euler(override.rotation[0], override.rotation[1], override.rotation[2])
        : new THREE.Euler(0, Math.PI, 0);
      this.spawnPointData = {
        position: new THREE.Vector3(ox, 2 + oy, targetZ + 10 + oz),
        rotation: rot,
      };
    }

    // Station Z coordinates used below.
    const zSteps = getShowcaseStationZ("steps");
    const zSlopes = getShowcaseStationZ("slopes");
    const zMovement = getShowcaseStationZ("movement");
    const zDoubleJump = getShowcaseStationZ("doubleJump");
    const zGrab = getShowcaseStationZ("grab");
    const zThrow = getShowcaseStationZ("throw");
    const zDoor = getShowcaseStationZ("door");
    const zVehicles = getShowcaseStationZ("vehicles");
    const zPlatformsMoving = getShowcaseStationZ("platformsMoving");
    const zPlatformsPhysics = getShowcaseStationZ("platformsPhysics");
    const zMaterials = getShowcaseStationZ("materials");
    const zVfx = getShowcaseStationZ("vfx");
    const zNavigation = getShowcaseStationZ("navigation");
    const zPortals = getShowcaseStationZ("portals");

    await this.yieldProgress(0.45);

    // --- Per-station geometry (gated by isTarget) ---

    if (isTarget("steps")) {
      // Rough plane section (materials + footing). Kept inside the showcase corridor.
      const roughPlane = new THREE.Mesh(new THREE.BoxGeometry(10, 0.6, 10), obstacleMat);
      roughPlane.position.set(20, bayTopY + 0.3, zSteps + 2);
      roughPlane.rotation.set(-0.08, 0.12, 0.06);
      roughPlane.name = "RoughPlane_col";
      roughPlane.receiveShadow = true;
      this.scene.add(roughPlane);
      this.meshes.push(roughPlane);
      roughPlane.updateWorldMatrix(true, false);
      this.colliders.push(this.colliderFactory.createTrimesh(roughPlane));

      // Step series
      const addStep = (name: string, size: THREE.Vector3, pos: THREE.Vector3) => {
        const step = new THREE.Mesh(new THREE.BoxGeometry(size.x, size.y, size.z), stepMat);
        step.position.copy(pos);
        step.name = name;
        step.receiveShadow = true;
        this.scene.add(step);
        this.meshes.push(step);
        step.updateWorldMatrix(true, false);
        this.colliders.push(this.colliderFactory.createTrimesh(step));
      };
      addStep("Step0_col", new THREE.Vector3(4, 0.14, 0.55), new THREE.Vector3(-8, bayTopY + 0.07, zSteps - 6));
      addStep("Step1_col", new THREE.Vector3(4, 0.14, 0.55), new THREE.Vector3(-8, bayTopY + 0.07, zSteps - 5));
      addStep("Step2_col", new THREE.Vector3(4, 0.14, 0.55), new THREE.Vector3(-8, bayTopY + 0.07, zSteps - 4));
      addStep("Step3_col", new THREE.Vector3(4, 0.14, 0.55), new THREE.Vector3(-8, bayTopY + 0.07, zSteps - 3));
      addStep("Step4_col", new THREE.Vector3(4, 0.2, 4), new THREE.Vector3(-8, bayTopY + 0.1, zSteps));
      this.createSectionLabel(
        "Steps & Autostep\nAutomatic stair climbing",
        new THREE.Vector3(0, 2.0, zSteps + 3),
        8.4,
        1.75,
      );
      this.createStaircase(new THREE.Vector3(8, bayTopY, zSteps - 6), 10, 0.14, 0.78, 4.8, stepMat);
      this.createStepsPhysicsPlayground(zSteps, bayTopY);
    } // end steps

    if (isTarget("slopes")) {
      // Slope lane: ~23.5, 43.1, 62.7 degrees (showcase station)
      const slopeAngles = [23.5, 43.1, 62.7];
      slopeAngles.forEach((deg, i) => {
        // Keep a consistent rise so the steep ramp doesn't clip the walls/ceiling.
        const angle = (deg * Math.PI) / 180;
        const desiredRise = 3.2;
        const thickness = 0.4;
        const width = 6.0;
        const length = THREE.MathUtils.clamp(desiredRise / Math.max(0.001, Math.sin(angle)), 3.6, 11.5);

        const slope = new THREE.Mesh(new THREE.BoxGeometry(width, thickness, length), slopeMat);
        // Positive X rotation drops the +Z end: the low end faces the player walking in from +Z
        // and the ramp climbs away toward -Z (the coin trail in CoinLayout follows that rise).
        slope.rotation.x = angle;

        // Place the low end's top edge flush with the bay surface, inside the pedestal footprint.
        const cos = Math.cos(angle);
        const sin = Math.sin(angle);
        const centerY = bayTopY - thickness * 0.5 * cos + length * 0.5 * sin;

        const bayHalfZ = bayLength * 0.5;
        const lowEndZ = zSlopes + (bayHalfZ - 1.2);
        const lowEndLocalZ = length * 0.5 * cos + thickness * 0.5 * sin;
        const centerZ = lowEndZ - lowEndLocalZ;

        const laneX = [-10, 0, 10][i] ?? 0;
        slope.position.set(laneX, centerY, centerZ);
        slope.name = `Slope${Math.round(deg)}_col`;
        slope.receiveShadow = true;
        this.scene.add(slope);
        this.meshes.push(slope);
        slope.updateWorldMatrix(true, false);
        this.colliders.push(this.colliderFactory.createTrimesh(slope));
      });
      this.createSectionLabel(
        "Slopes\n23.5\u00B0 \u2022 43.1\u00B0 \u2022 62.7\u00B0",
        new THREE.Vector3(0, 3.6, zSlopes + 6),
        7.2,
        1.55,
      );
    } // end slopes

    await this.yieldProgress(0.55);

    if (isTarget("movement")) {
      // Combined movement bay: ladder + crouch + rope in a single platform stage.
      this.createLadder("MainLadder", new THREE.Vector3(14, bayTopY, zMovement), 4.2, obstacleMat);
      this.createCrouchCourse(new THREE.Vector3(0, bayTopY, zMovement), obstacleMat);
      this.createSectionLabel(
        "Movement\nW/S climb \u2022 C crouch \u2022 Space jump off rope",
        new THREE.Vector3(0, 3.0, zMovement + 6),
        11.2,
        2.25,
      );
    } // end movement

    if (isTarget("doubleJump")) {
      this.createDoubleJumpCourse(new THREE.Vector3(-6, bayTopY, zDoubleJump), stepMat);
      this.createSectionLabel(
        "Double Jump\nSpace \u2022 Multi-tier jump platforms",
        new THREE.Vector3(-2, 4.9, zDoubleJump),
        7.6,
        1.65,
      );
    } // end doubleJump

    await this.yieldProgress(0.6);

    if (isTarget("grab")) {
      this.createSectionLabel("Grab & Pull\nPress F to grab / release", new THREE.Vector3(0, 2.55, zGrab), 10.2, 2.2);
      const grabbableMat = new THREE.MeshPhysicalMaterial({
        color: 0x4fa8d8,
        roughness: 0.3,
        metalness: 0.0,
        clearcoat: 1.0,
        clearcoatRoughness: 0.05,
      });
      this.createDynamicBox(
        "PushCubeS",
        new THREE.Vector3(-4, bayTopY + 0.5, zGrab - 0.5),
        new THREE.Vector3(1.0, 1.0, 1.0),
        grabbableMat,
        { grabbable: true, grabWeight: 0.85, mass: 18, linearDamping: 0.5, angularDamping: 1.1 },
      );
      this.createDynamicBox(
        "PushCubeM",
        new THREE.Vector3(0, bayTopY + 0.65, zGrab - 0.5),
        new THREE.Vector3(1.3, 1.3, 1.3),
        grabbableMat,
        { grabbable: true, grabWeight: 0.6, mass: 30, linearDamping: 0.56, angularDamping: 1.2 },
      );
      this.createDynamicBox(
        "PushCubeL",
        new THREE.Vector3(4.4, bayTopY + 0.8, zGrab - 0.5),
        new THREE.Vector3(1.6, 1.6, 1.6),
        grabbableMat,
        { grabbable: true, grabWeight: 0.4, mass: 46, linearDamping: 0.62, angularDamping: 1.3 },
      );
      this.createDynamicBox(
        "PushCubeTinyA",
        new THREE.Vector3(2.2, bayTopY + 0.25, zGrab + 3),
        new THREE.Vector3(0.5, 0.5, 0.5),
        obstacleMat,
        { grabbable: false, mass: 7.5, linearDamping: 0.42, angularDamping: 0.9 },
      );
      this.createDynamicBox(
        "PushCubeTinyB",
        new THREE.Vector3(-2.2, bayTopY + 0.25, zGrab + 3),
        new THREE.Vector3(0.5, 0.5, 0.5),
        obstacleMat,
        { grabbable: false, mass: 7.5, linearDamping: 0.42, angularDamping: 0.9 },
      );
      // A low curb behind the boxes: push one into it and it stops; the player can hop it.
      this.createFixedStaticBox(
        "GrabCurb",
        new THREE.Vector3(16, 0.45, 0.5),
        new THREE.Vector3(0, bayTopY + 0.225, zGrab - 4.6),
        new THREE.Euler(),
        obstacleMat,
      );
      this.createSpinningToy(new THREE.Vector3(14, 2.5, zGrab - 2), obstacleMat);
    } // end grab

    if (isTarget("throw")) {
      this.createSectionLabel(
        "Pick Up & Throw\nF to pick up \u2022 LMB to throw \u2022 C to drop",
        new THREE.Vector3(0, 3.6, zThrow + 5),
        11.0,
        2.25,
      );

      // ── THROW STATION — CARNIVAL GALLERY ENVIRONMENT ──────────────────────
      //
      // Layout (viewed from above, player spawns at zThrow+4 facing -Z):
      //
      //   zThrow+4   PLAYER SPAWN (facing toward targets)
      //   zThrow+2   ──── Throwing line (glowing floor strip) ────
      //   zThrow+1   ┌──Shelf──┐  Pickup objects on display shelf
      //   zThrow     │         │
      //   zThrow-1   └─────────┘
      //   zThrow-2   ┌─LANE─┬─LANE─┬─LANE─┐  Three target lanes
      //              │Bottle│Brick │ Cans  │
      //   zThrow-3   │      │ Wall │       │
      //   zThrow-4   └──────┴──────┴───────┘
      //   zThrow-5   ═══ BACKDROP WALL (catches debris) ═══
      //
      //   x:  -8 ──── -5 ──── 0 ──── +5 ──── +8

      const targetZ = zThrow - 2.45;
      const throwLineZ = zThrow + 1.7;
      const throwMarkZ = zThrow + 2.45;
      const pickupConsoleZ = zThrow + 2.55;
      const backdropZ = zThrow - 4.35;
      const laneStartZ = throwLineZ - 0.35;
      const laneEndZ = targetZ + 0.9;
      const laneLength = laneStartZ - laneEndZ;
      const laneThemes = [
        { x: -5, color: 0x4aa6ff, glow: 0x77d7ff, name: "Bottle" },
        { x: 0, color: 0xff7a38, glow: 0xffb066, name: "Impact" },
        { x: 5, color: 0x54df94, glow: 0x94ffc2, name: "Can" },
      ] as const;
      const addStaticMesh = (mesh: THREE.Mesh, name: string, withCollider = true): THREE.Mesh => {
        mesh.name = name;
        this.scene.add(mesh);
        this.meshes.push(mesh);
        if (withCollider) {
          mesh.updateWorldMatrix(true, false);
          this.colliders.push(this.colliderFactory.createTrimesh(mesh));
        }
        return mesh;
      };
      const addFixedCuboidCollider = (center: THREE.Vector3, size: THREE.Vector3, kind = "throw-station"): void => {
        const body = this.physicsWorld.world.createRigidBody(
          RAPIER.RigidBodyDesc.fixed().setTranslation(center.x, center.y, center.z),
        );
        body.userData = { kind };
        const collider = this.physicsWorld.world.createCollider(
          RAPIER.ColliderDesc.cuboid(size.x / 2, size.y / 2, size.z / 2)
            .setFriction(0.7)
            .setCollisionGroups(COLLISION_GROUP_WORLD),
          body,
        );
        this.bodies.push(body);
        this.colliders.push(collider);
      };

      const throwShellMat = new THREE.MeshPhysicalMaterial({
        color: 0xff6a1a,
        roughness: 0.28,
        metalness: 0.0,
        clearcoat: 1.0,
        clearcoatRoughness: 0.08,
        emissive: 0x9a3100,
        emissiveIntensity: 0.12,
      });
      const throwPanelMat = new THREE.MeshStandardMaterial({
        color: 0x1f2734,
        roughness: 0.72,
        metalness: 0.18,
      });
      const throwDeckMat = new THREE.MeshStandardMaterial({
        color: 0x2b3240,
        roughness: 0.82,
        metalness: 0.08,
      });
      const throwTrimMat = new THREE.MeshStandardMaterial({
        color: 0x0b141f,
        roughness: 0.24,
        metalness: 0.2,
        emissive: 0x52d6ff,
        emissiveIntensity: 1.65,
      });
      const throwGlowMat = new THREE.MeshStandardMaterial({
        color: 0x090a0d,
        roughness: 0.15,
        metalness: 0.0,
        emissive: 0xff934d,
        emissiveIntensity: 2.2,
      });
      const throwMarkOuterMat = new THREE.MeshStandardMaterial({
        color: 0xff7b2e,
        roughness: 0.28,
        metalness: 0.0,
        emissive: 0xaa3200,
        emissiveIntensity: 0.16,
      });
      throwMarkOuterMat.polygonOffset = true;
      throwMarkOuterMat.polygonOffsetFactor = -2;
      throwMarkOuterMat.polygonOffsetUnits = -4;
      const throwMarkInnerMat = new THREE.MeshStandardMaterial({
        color: 0x263140,
        roughness: 0.72,
        metalness: 0.16,
      });
      throwMarkInnerMat.polygonOffset = true;
      throwMarkInnerMat.polygonOffsetFactor = -3;
      throwMarkInnerMat.polygonOffsetUnits = -5;
      const throwMarkTrimMat = new THREE.MeshStandardMaterial({
        color: 0x151c24,
        roughness: 0.18,
        metalness: 0.0,
        emissive: 0xff964f,
        emissiveIntensity: 1.8,
      });
      throwMarkTrimMat.polygonOffset = true;
      throwMarkTrimMat.polygonOffsetFactor = -4;
      throwMarkTrimMat.polygonOffsetUnits = -6;
      const throwSupportMat = new THREE.MeshStandardMaterial({
        color: 0x637184,
        roughness: 0.4,
        metalness: 0.45,
      });

      const arenaBase = new THREE.Mesh(new RoundedBoxGeometry(19.2, 0.18, 10.4, 4, 0.08), throwDeckMat);
      arenaBase.position.set(0, bayTopY + 0.09, zThrow - 0.15);
      arenaBase.receiveShadow = true;
      addStaticMesh(arenaBase, "ThrowArenaBase_col", false);
      addFixedCuboidCollider(new THREE.Vector3(0, bayTopY + 0.09, zThrow - 0.15), new THREE.Vector3(19.2, 0.18, 10.4));

      const centralRunway = new THREE.Mesh(new RoundedBoxGeometry(12.2, 0.08, 3.0, 4, 0.05), throwPanelMat);
      centralRunway.position.set(0, bayTopY + 0.14, zThrow - 0.75);
      centralRunway.receiveShadow = true;
      addStaticMesh(centralRunway, "ThrowRunway_col", false);
      addFixedCuboidCollider(new THREE.Vector3(0, bayTopY + 0.14, zThrow - 0.75), new THREE.Vector3(12.2, 0.08, 3.0));

      const throwDiscOuter = new THREE.Mesh(new THREE.CircleGeometry(1.65, 40), throwMarkOuterMat);
      throwDiscOuter.rotation.x = -Math.PI / 2;
      throwDiscOuter.position.set(0, bayTopY + 0.187, throwMarkZ);
      addStaticMesh(throwDiscOuter, "ThrowDiscOuter_col", false);

      const throwDiscInner = new THREE.Mesh(new THREE.CircleGeometry(1.12, 40), throwMarkInnerMat);
      throwDiscInner.rotation.x = -Math.PI / 2;
      throwDiscInner.position.set(0, bayTopY + 0.189, throwMarkZ);
      addStaticMesh(throwDiscInner, "ThrowDiscInner_col", false);

      const throwDiscRing = new THREE.Mesh(new THREE.RingGeometry(1.19, 1.34, 48), throwMarkTrimMat);
      throwDiscRing.rotation.x = -Math.PI / 2;
      throwDiscRing.position.set(0, bayTopY + 0.191, throwMarkZ);
      addStaticMesh(throwDiscRing, "ThrowDiscRing", false);

      const throwLine = new THREE.Mesh(new THREE.PlaneGeometry(13.6, 0.18), throwMarkTrimMat);
      throwLine.rotation.x = -Math.PI / 2;
      throwLine.position.set(0, bayTopY + 0.192, throwLineZ);
      addStaticMesh(throwLine, "ThrowLine", false);

      const overheadFrame = new THREE.Mesh(new RoundedBoxGeometry(18.8, 4.2, 0.34, 4, 0.08), throwShellMat);
      overheadFrame.position.set(0, bayTopY + 2.25, backdropZ - 0.04);
      addStaticMesh(overheadFrame, "ThrowBackdropFrame_col", false);
      addFixedCuboidCollider(
        new THREE.Vector3(0, bayTopY + 2.25, backdropZ - 0.04),
        new THREE.Vector3(18.8, 4.2, 0.34),
      );

      const backdropInset = new THREE.Mesh(new THREE.BoxGeometry(16.9, 3.25, 0.16), throwPanelMat);
      backdropInset.position.set(0, bayTopY + 1.75, backdropZ + 0.08);
      backdropInset.receiveShadow = true;
      addStaticMesh(backdropInset, "ThrowBackdrop_col", false);
      addFixedCuboidCollider(
        new THREE.Vector3(0, bayTopY + 1.75, backdropZ + 0.08),
        new THREE.Vector3(16.9, 3.25, 0.16),
      );

      const backdropHeader = new THREE.Mesh(new RoundedBoxGeometry(9.8, 0.48, 0.5, 4, 0.08), throwGlowMat);
      backdropHeader.position.set(0, bayTopY + 3.82, backdropZ + 0.12);
      addStaticMesh(backdropHeader, "ThrowBackdropHeader", false);
      addFixedCuboidCollider(new THREE.Vector3(0, bayTopY + 3.82, backdropZ + 0.12), new THREE.Vector3(9.8, 0.48, 0.5));

      for (const px of [-8.25, 8.25]) {
        const tower = new THREE.Mesh(new RoundedBoxGeometry(1.05, 3.2, 1.2, 4, 0.07), throwSupportMat);
        tower.position.set(px, bayTopY + 1.62, zThrow - 0.1);
        tower.castShadow = true;
        tower.receiveShadow = true;
        addStaticMesh(tower, `ThrowSideTower_${px < 0 ? "L" : "R"}_col`, false);
        addFixedCuboidCollider(new THREE.Vector3(px, bayTopY + 1.62, zThrow - 0.1), new THREE.Vector3(1.05, 3.2, 1.2));

        const towerStrip = new THREE.Mesh(new THREE.BoxGeometry(0.16, 2.5, 0.14), throwTrimMat);
        towerStrip.position.set(px + (px < 0 ? 0.34 : -0.34), bayTopY + 1.7, zThrow + 0.05);
        addStaticMesh(towerStrip, `ThrowSideTowerGlow_${px < 0 ? "L" : "R"}`, false);
      }

      const consoleShellMat = new THREE.MeshPhysicalMaterial({
        color: 0xf46b2c,
        roughness: 0.34,
        metalness: 0.0,
        clearcoat: 1.0,
        clearcoatRoughness: 0.08,
        emissive: 0x6d2500,
        emissiveIntensity: 0.08,
      });
      const consoleTopMat = new THREE.MeshStandardMaterial({
        color: 0x253140,
        roughness: 0.6,
        metalness: 0.25,
      });
      for (const side of [-1, 1]) {
        const consoleX = side * 5.8;
        const console = new THREE.Mesh(new RoundedBoxGeometry(4.2, 0.72, 1.85, 4, 0.07), consoleShellMat);
        console.position.set(consoleX, bayTopY + 0.36, pickupConsoleZ);
        console.castShadow = true;
        console.receiveShadow = true;
        addStaticMesh(console, `ThrowPickupConsole_${side < 0 ? "L" : "R"}_col`, false);
        addFixedCuboidCollider(
          new THREE.Vector3(consoleX, bayTopY + 0.36, pickupConsoleZ),
          new THREE.Vector3(4.2, 0.72, 1.85),
        );

        const consoleTop = new THREE.Mesh(new THREE.BoxGeometry(3.5, 0.08, 1.18), consoleTopMat);
        consoleTop.position.set(consoleX, bayTopY + 0.73, pickupConsoleZ - 0.05);
        addStaticMesh(consoleTop, `ThrowPickupConsoleTop_${side < 0 ? "L" : "R"}`, false);
      }

      const pickupPadXs = [-6.65, -5.4, -4.15, 4.15, 5.4, 6.65];
      for (const padX of pickupPadXs) {
        const padBase = new THREE.Mesh(new THREE.CylinderGeometry(0.48, 0.48, 0.05, 24), throwPanelMat);
        padBase.position.set(padX, bayTopY + 0.73, pickupConsoleZ - 0.44);
        addStaticMesh(padBase, `ThrowPickupPadBase_${padX.toFixed(2)}`, false);

        const pad = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.42, 0.05, 24), throwTrimMat);
        pad.position.set(padX, bayTopY + 0.77, pickupConsoleZ - 0.44);
        addStaticMesh(pad, `ThrowPickupPad_${padX.toFixed(2)}`, false);
      }

      const propCrateMat = new THREE.MeshStandardMaterial({
        color: 0x4a5568,
        roughness: 0.55,
        metalness: 0.32,
      });
      const propAccentMat = new THREE.MeshStandardMaterial({
        color: 0x131920,
        roughness: 0.18,
        metalness: 0.08,
        emissive: 0xff8a4d,
        emissiveIntensity: 1.2,
      });
      for (const side of [-1, 1]) {
        const propX = side * 8.05;
        const propZ = zThrow - 2.2;

        const crateBase = new THREE.Mesh(new RoundedBoxGeometry(1.25, 0.8, 1.05, 3, 0.05), propCrateMat);
        crateBase.position.set(propX, bayTopY + 0.4, propZ);
        crateBase.castShadow = true;
        crateBase.receiveShadow = true;
        addStaticMesh(crateBase, `ThrowPropCrateBase_${side < 0 ? "L" : "R"}`, false);
        addFixedCuboidCollider(new THREE.Vector3(propX, bayTopY + 0.4, propZ), new THREE.Vector3(1.25, 0.8, 1.05));

        const crateTop = new THREE.Mesh(new RoundedBoxGeometry(0.8, 0.52, 0.8, 3, 0.04), propCrateMat);
        crateTop.position.set(propX + side * 0.34, bayTopY + 1.06, propZ + 0.14);
        crateTop.castShadow = true;
        crateTop.receiveShadow = true;
        addStaticMesh(crateTop, `ThrowPropCrateTop_${side < 0 ? "L" : "R"}`, false);
        addFixedCuboidCollider(
          new THREE.Vector3(propX + side * 0.34, bayTopY + 1.06, propZ + 0.14),
          new THREE.Vector3(0.8, 0.52, 0.8),
        );

        for (let i = 0; i < 3; i++) {
          const canister = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 0.58, 12), propAccentMat);
          canister.position.set(propX + side * (-0.35 + i * 0.24), bayTopY + 0.3, zThrow + 3.05);
          addStaticMesh(canister, `ThrowPropCanister_${side < 0 ? "L" : "R"}_${i}`, false);
        }
      }

      for (const side of [-1, 1]) {
        for (let i = 0; i < 3; i++) {
          const decal = new THREE.Mesh(
            new THREE.BoxGeometry(0.55, 0.015, 0.4),
            new THREE.MeshStandardMaterial({
              color: 0x15181d,
              roughness: 0.2,
              metalness: 0.0,
              emissive: i === 1 ? 0xff934d : 0x52d6ff,
              emissiveIntensity: 1.3,
            }),
          );
          decal.position.set(side * 7.4, bayTopY + 0.11, zThrow + 1.15 - i * 1.15);
          decal.rotation.y = side * 0.42;
          addStaticMesh(decal, `ThrowEdgeDecal_${side < 0 ? "L" : "R"}_${i}`, false);
        }
      }

      for (const theme of laneThemes) {
        const laneDeck = new THREE.Mesh(new RoundedBoxGeometry(3.4, 0.12, laneLength + 1.1, 4, 0.04), throwPanelMat);
        laneDeck.position.set(theme.x, bayTopY + 0.13, (laneStartZ + laneEndZ) * 0.5);
        laneDeck.receiveShadow = true;
        addStaticMesh(laneDeck, `ThrowLaneDeck_${theme.name}`, false);

        const laneBorder = new THREE.Mesh(
          new THREE.BoxGeometry(3.05, 0.04, laneLength + 0.4),
          new THREE.MeshStandardMaterial({
            color: 0x0b0d11,
            roughness: 0.18,
            metalness: 0.0,
            emissive: theme.color,
            emissiveIntensity: 1.4,
          }),
        );
        laneBorder.position.set(theme.x, bayTopY + 0.2, (laneStartZ + laneEndZ) * 0.5);
        addStaticMesh(laneBorder, `ThrowLaneBorder_${theme.name}`, false);

        const laneGuide = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.04, laneLength + 0.7), throwTrimMat);
        laneGuide.position.set(theme.x, bayTopY + 0.24, (laneStartZ + laneEndZ) * 0.5);
        addStaticMesh(laneGuide, `ThrowLaneGuide_${theme.name}`, false);

        const laneBackboard = new THREE.Mesh(
          new RoundedBoxGeometry(3.1, 2.3, 0.18, 4, 0.06),
          new THREE.MeshStandardMaterial({
            color: 0x202631,
            roughness: 0.7,
            metalness: 0.18,
            emissive: theme.color,
            emissiveIntensity: 0.16,
          }),
        );
        laneBackboard.position.set(theme.x, bayTopY + 1.52, targetZ - 0.95);
        addStaticMesh(laneBackboard, `ThrowLaneBackboard_${theme.name}`, false);
        addFixedCuboidCollider(
          new THREE.Vector3(theme.x, bayTopY + 1.52, targetZ - 0.95),
          new THREE.Vector3(3.1, 2.3, 0.18),
        );

        const laneHalo = new THREE.Mesh(
          new RoundedBoxGeometry(2.5, 0.18, 0.16, 4, 0.04),
          new THREE.MeshStandardMaterial({
            color: 0x111317,
            roughness: 0.2,
            metalness: 0.0,
            emissive: theme.glow,
            emissiveIntensity: 2.0,
          }),
        );
        laneHalo.position.set(theme.x, bayTopY + 2.42, targetZ - 0.77);
        addStaticMesh(laneHalo, `ThrowLaneHalo_${theme.name}`, false);
      }

      const bottlePedestal = new THREE.Mesh(
        new RoundedBoxGeometry(3.2, 0.72, 2.3, 4, 0.06),
        new THREE.MeshStandardMaterial({
          color: 0x305f9a,
          roughness: 0.45,
          metalness: 0.22,
        }),
      );
      bottlePedestal.position.set(-5, bayTopY + 0.36, targetZ);
      bottlePedestal.receiveShadow = true;
      addStaticMesh(bottlePedestal, "BottlePedestal_col", false);
      addFixedCuboidCollider(new THREE.Vector3(-5, bayTopY + 0.36, targetZ), new THREE.Vector3(3.2, 0.72, 2.3));

      const bottlePedestalTop = new THREE.Mesh(new THREE.BoxGeometry(2.55, 0.08, 1.6), throwPanelMat);
      bottlePedestalTop.position.set(-5, bayTopY + 0.74, targetZ);
      addStaticMesh(bottlePedestalTop, "BottlePedestalTop", false);

      const bottleMat = new THREE.MeshStandardMaterial({
        color: 0xf4e2c8,
        roughness: 0.24,
        metalness: 0.05,
      });
      const bottleR = 0.12;
      const bottleH = 0.22;
      const bottleBaseX = -5;
      const bottleTop = bayTopY + 0.74;
      const bottleSpacing = bottleR * 2.8;
      [
        [bottleBaseX - bottleSpacing, bottleBaseX, bottleBaseX + bottleSpacing],
        [bottleBaseX - bottleSpacing * 0.5, bottleBaseX + bottleSpacing * 0.5],
        [bottleBaseX],
      ].forEach((row, rowIdx) => {
        row.forEach((x) => {
          const y = bottleTop + bottleH + rowIdx * bottleH * 2;
          const mesh = new THREE.Mesh(new THREE.CylinderGeometry(bottleR * 0.65, bottleR, bottleH * 2, 10), bottleMat);
          mesh.position.set(x, y, targetZ);
          mesh.castShadow = true;
          mesh.receiveShadow = true;
          this.scene.add(mesh);
          this.meshes.push(mesh);
          const bd = RAPIER.RigidBodyDesc.dynamic().setTranslation(x, y, targetZ);
          const body = this.physicsWorld.world.createRigidBody(bd);
          body.setLinearDamping(0.18);
          body.setAngularDamping(0.48);
          this.physicsWorld.world.createCollider(
            RAPIER.ColliderDesc.cylinder(bottleH, bottleR)
              .setFriction(0.5)
              .setRestitution(0.15)
              .setMass(0.72)
              .setCollisionGroups(COLLISION_GROUP_WORLD),
            body,
          );
          body.userData = { kind: "throwable" };
          this.bodies.push(body);
          this.dynamicBodiesArr.push({
            mesh,
            body,
            prevPos: new THREE.Vector3(x, y, targetZ),
            currPos: new THREE.Vector3(x, y, targetZ),
            prevQuat: new THREE.Quaternion(),
            currQuat: new THREE.Quaternion(),
            hasPose: false,
          });
        });
      });

      const impactPedestal = new THREE.Mesh(new RoundedBoxGeometry(3.55, 0.78, 2.45, 4, 0.06), throwShellMat);
      impactPedestal.position.set(0, bayTopY + 0.39, targetZ);
      impactPedestal.receiveShadow = true;
      addStaticMesh(impactPedestal, "ImpactPedestal_col", false);
      addFixedCuboidCollider(new THREE.Vector3(0, bayTopY + 0.39, targetZ), new THREE.Vector3(3.55, 0.78, 2.45));

      const impactFace = new THREE.Mesh(
        new THREE.BoxGeometry(2.7, 1.7, 0.1),
        new THREE.MeshStandardMaterial({
          color: 0x31160d,
          roughness: 0.65,
          metalness: 0.1,
          emissive: 0xff7a38,
          emissiveIntensity: 0.18,
        }),
      );
      impactFace.position.set(0, bayTopY + 1.18, targetZ - 0.78);
      addStaticMesh(impactFace, "ImpactLaneFace", false);

      const targetMat = new THREE.MeshStandardMaterial({
        color: 0xb52e2e,
        roughness: 0.62,
        metalness: 0.04,
        emissive: 0x240707,
        emissiveIntensity: 0.08,
      });
      for (let row = 0; row < 5; row++) {
        for (let col = 0; col < 6; col++) {
          const brickW = 0.4;
          const brickH = 0.25;
          const brickD = 0.22;
          const xOff = row % 2 === 0 ? 0 : brickW * 0.5;
          const x = (col - 2.5) * brickW + xOff;
          const y = bayTopY + 0.79 + brickH * 0.5 + row * brickH;
          this.createDynamicBox(
            `Target_${row}_${col}`,
            new THREE.Vector3(x, y, targetZ),
            new THREE.Vector3(brickW, brickH, brickD),
            targetMat,
            { mass: 0.65, linearDamping: 0.35, angularDamping: 0.9 },
          );
        }
      }

      const canPedestal = new THREE.Mesh(
        new RoundedBoxGeometry(3.2, 0.72, 2.3, 4, 0.06),
        new THREE.MeshStandardMaterial({
          color: 0x287653,
          roughness: 0.42,
          metalness: 0.25,
        }),
      );
      canPedestal.position.set(5, bayTopY + 0.36, targetZ);
      canPedestal.receiveShadow = true;
      addStaticMesh(canPedestal, "CanPedestal_col", false);
      addFixedCuboidCollider(new THREE.Vector3(5, bayTopY + 0.36, targetZ), new THREE.Vector3(3.2, 0.72, 2.3));

      const canPedestalTop = new THREE.Mesh(new THREE.BoxGeometry(2.55, 0.08, 1.6), throwPanelMat);
      canPedestalTop.position.set(5, bayTopY + 0.74, targetZ);
      addStaticMesh(canPedestalTop, "CanPedestalTop", false);

      const canMat = new THREE.MeshStandardMaterial({
        color: 0xc8d0d5,
        roughness: 0.22,
        metalness: 0.84,
      });
      const canR = 0.1;
      const canH = 0.14;
      const canBaseX = 5;
      const canTop = bayTopY + 0.74;
      const canSpacing = canR * 2.7;
      [
        [-1.5, -0.5, 0.5, 1.5].map((i) => canBaseX + i * canSpacing),
        [-1, 0, 1].map((i) => canBaseX + i * canSpacing),
        [-0.5, 0.5].map((i) => canBaseX + i * canSpacing),
        [canBaseX],
      ].forEach((row, rowIdx) => {
        row.forEach((x) => {
          const y = canTop + canH + rowIdx * canH * 2;
          const mesh = new THREE.Mesh(new THREE.CylinderGeometry(canR, canR, canH * 2, 8), canMat);
          mesh.position.set(x, y, targetZ);
          mesh.castShadow = true;
          this.scene.add(mesh);
          this.meshes.push(mesh);
          const bd = RAPIER.RigidBodyDesc.dynamic().setTranslation(x, y, targetZ);
          const body = this.physicsWorld.world.createRigidBody(bd);
          body.setLinearDamping(0.24);
          body.setAngularDamping(0.64);
          this.physicsWorld.world.createCollider(
            RAPIER.ColliderDesc.cylinder(canH, canR)
              .setFriction(0.3)
              .setRestitution(0.35)
              .setMass(0.16)
              .setCollisionGroups(COLLISION_GROUP_WORLD),
            body,
          );
          body.userData = { kind: "throwable" };
          this.bodies.push(body);
          this.dynamicBodiesArr.push({
            mesh,
            body,
            prevPos: new THREE.Vector3(x, y, targetZ),
            currPos: new THREE.Vector3(x, y, targetZ),
            prevQuat: new THREE.Quaternion(),
            currQuat: new THREE.Quaternion(),
            hasPose: false,
          });
        });
      });
    } // end throw

    if (isTarget("door")) {
      this.createSectionLabel("Door & Beacon\nPress F near objects", new THREE.Vector3(0, 2.55, zDoor), 10.2, 2.15);
    } // end door

    if (isTarget("vehicles")) {
      this.createSectionLabel(
        "Vehicles\nF to enter / exit \u2022 E/Q altitude (drone)",
        new THREE.Vector3(0, 2.55, zVehicles),
        9.2,
        2.05,
      );
      this.createVehicleCrashPlayground(zVehicles, bayTopY);
    } // end vehicles

    await this.yieldProgress(0.7);

    if (isTarget("platformsMoving")) {
      // Platform stage A: kinematic moving platforms (single bay).
      this.createKinematicPlatform(
        "SideMovePlatform",
        new THREE.Vector3(5, 0.2, 5),
        new THREE.Vector3(-12, bayTopY + 0.1, zPlatformsMoving + 3),
        "x",
        0.5,
        5,
        kinematicPlatformMat,
      );
      this.createKinematicPlatform(
        "ElevatePlatform",
        new THREE.Vector3(5, 0.2, 5),
        new THREE.Vector3(0, bayTopY + 2.2, zPlatformsMoving + 3),
        "yRotate",
        0.5,
        2,
        kinematicPlatformMat,
      );
      this.createKinematicPlatform(
        "RotatePlatform",
        new THREE.Vector3(5, 0.2, 5),
        new THREE.Vector3(12, bayTopY + 0.1, zPlatformsMoving + 3),
        "rotateY",
        0.5,
        0,
        kinematicPlatformMat,
      );
      this.createSectionLabel(
        "Moving Platforms\nSide \u2022 Elevating \u2022 Rotating",
        new THREE.Vector3(0, 3.6, zPlatformsMoving + 6.5),
        9.2,
        1.9,
      );
    } // end platformsMoving

    await this.yieldProgress(0.75);

    if (isTarget("platformsPhysics")) {
      // Platform stage B: readable physics interactions.
      const boostPadJumpMultiplier = 6.0;
      const boostPlatformMat = new THREE.MeshPhysicalMaterial({
        color: 0x6cf7c9,
        roughness: 0.22,
        metalness: 0.0,
        clearcoat: 1.0,
        clearcoatRoughness: 0.08,
        emissive: 0x21d19d,
        emissiveIntensity: 0.18,
      });
      const drumPlatformMat = new THREE.MeshPhysicalMaterial({
        color: 0xffd36b,
        roughness: 0.22,
        metalness: 0.0,
        clearcoat: 1.0,
        clearcoatRoughness: 0.08,
        emissive: 0xffaa1f,
        emissiveIntensity: 0.16,
      });
      this.createFixedStaticBox(
        "BoostPlatformStatic",
        new THREE.Vector3(5.2, 0.28, 5.2),
        new THREE.Vector3(-12, bayTopY + 0.14, zPlatformsPhysics + 2.25),
        new THREE.Euler(),
        boostPlatformMat,
        "boost-platform",
        { jumpBoostMultiplier: boostPadJumpMultiplier, autoBounce: true },
      );
      this.createKinematicDrum(
        "RollingDrum",
        new THREE.Vector3(0, bayTopY + 0.82, zPlatformsPhysics + 2.1),
        1.55,
        9.5,
        "rotateX",
        0.85,
        drumPlatformMat,
      );
      this.createFloatingPlatform(
        "BoostMovingPlatform",
        new THREE.Vector3(4.2, 0.22, 4.2),
        new THREE.Vector3(12, bayTopY + 1.15, zPlatformsPhysics - 2.75),
        floatingPlatformMat,
        { lockX: false, lockY: false, lockZ: true, rotX: true, rotY: false, rotZ: true },
        { minX: 8, maxX: 16, speedX: 2.35 },
        { kind: "boost-platform", jumpBoostMultiplier: boostPadJumpMultiplier, autoBounce: true },
      );
      this.createSectionLabel(
        "Physics Platforms\nBoost Pad \u2022 Rolling Drum \u2022 Moving Boost Pad",
        new THREE.Vector3(0, 3.6, zPlatformsPhysics + 6.5),
        12.4,
        2.05,
      );
    } // end platformsPhysics

    if (isTarget("materials")) {
      // Materials bay.
      this.createSectionLabel(
        "Materials\nGlass \u2022 Mirror \u2022 Copper \u2022 Ceramic \u2022 Emissive\nRough \u2022 Metal \u2022 Brushed \u2022 Iridescent \u2022 Lava",
        new THREE.Vector3(0, 3.2, zMaterials + 6),
        11.4,
        2.45,
      );
      this.createMaterialsBay(new THREE.Vector3(0, bayTopY, zMaterials), bayWidth, obstacleMat);
      this.createMaterialsPhysicsProps(new THREE.Vector3(0, bayTopY, zMaterials), bayWidth);
    } // end materials

    await this.yieldProgress(0.85);

    if (isTarget("vfx")) {
      // VFX bay.
      this.createSectionLabel(
        "Visual Effects\nDissolve \u2022 Fire & Smoke \u2022 Lightning & Rain \u2022 Glowing Ring",
        new THREE.Vector3(0, 3.2, zVfx + 6),
        11.4,
        2.15,
      );
      await this.createVfxBayV2(new THREE.Vector3(0, bayTopY, zVfx), bayWidth);
    } // end vfx

    if (isTarget("navigation")) {
      // Navigation bay: navmesh for the creature garden (CreatureSystem populates it).
      this.createSectionLabel(
        "Creature Garden\nNavmesh AI \u2022 Stomp the chompers \u2022 N=navmesh \u2022 T=send critter",
        new THREE.Vector3(0, 3.2, zNavigation + 6),
        11.4,
        2.25,
      );
      await this.createNavcatBay(zNavigation, bayTopY);
    } // end navigation

    if (isTarget("portals")) {
      // Warp rings: PortalSystem builds the rings, props and launcher; this adds the sign and a
      // rim around the floor ring so the hole in the "floor" reads at a glance.
      this.createSectionLabel(
        "Warp Rings\nIn one, out the other • momentum is kept",
        new THREE.Vector3(0, 3.2, zPortals + 6),
        11.4,
        2.25,
      );
      const padMat = createToyMaterial(TOY_PALETTE.white, { roughness: 0.4 });
      const pad = new THREE.Mesh(new THREE.TorusGeometry(1.32, 0.16, 12, 48).rotateX(Math.PI / 2), padMat);
      pad.position.set(3, bayTopY + 0.04, zPortals + 1);
      pad.name = "WarpPad_floor";
      pad.receiveShadow = true;
      this.scene.add(pad);
      this.meshes.push(pad);
      this.createTrampoline(new THREE.Vector3(-2, bayTopY, zPortals - 4));
    } // end portals

    await this.yieldProgress(0.92);

    // --- Visual polish (skip in single-station mode) ---
    // Open-air design: only floor-level decorations, no wall/ceiling references.
    if (course) await this.createAdventureCourse(getShowcaseStationZ(SHOWCASE_COURSE_KEY));

    if (buildAll) {
      this.addFloorCenterline(hallLength, showcaseCenterZ);
      this.addDustMotes(hallWidth, hallLength, showcaseCenterZ);
    } // end buildAll visual polish

    // Cotton-ball cloud sea + sky puffs so the walkway reads as a floating toy island.
    // The course runs ~195 m onward (-Z) from its origin, so its clouds centre on its middle.
    const cloudCenterZ = buildAll ? showcaseCenterZ : getShowcaseStationZ(this.stationFilterKey!) - (course ? 96 : 0);
    const cloudHalf = buildAll
      ? new THREE.Vector2(hallWidth / 2, hallLength / 2)
      : course
        ? new THREE.Vector2(38, 116)
        : new THREE.Vector2(stationFloorSize.x / 2, stationFloorSize.z / 2);
    const clouds = createToyboxClouds({
      bounds: new THREE.Box2(
        new THREE.Vector2(-cloudHalf.x, cloudCenterZ - cloudHalf.y),
        new THREE.Vector2(cloudHalf.x, cloudCenterZ + cloudHalf.y),
      ),
      seaY: -14,
      density: (buildAll ? 1 : 0.6) * (this.supportsAdvancedGpuEffects ? 1 : 0.5),
    });
    this.scene.add(clouds);
    this.meshes.push(clouds);

    // Floating islands on the horizon give the sky a sense of place and scale; a single
    // station gets a lighter ring so its demo still sits in the same world, not a void.
    {
      // Islands ring a wider box around one station so they stay distant backdrop.
      const islandHalf = buildAll ? cloudHalf : course ? new THREE.Vector2(86, 158) : new THREE.Vector2(70, 70);
      const islands = createToyboxIslands({
        bounds: new THREE.Box2(
          new THREE.Vector2(-islandHalf.x, cloudCenterZ - islandHalf.y),
          new THREE.Vector2(islandHalf.x, cloudCenterZ + islandHalf.y),
        ),
        seaY: -14,
        density: (buildAll ? 1 : 0.7) * (this.supportsAdvancedGpuEffects ? 1 : 0.6),
      });
      this.scene.add(islands);
      this.meshes.push(islands);
    }

    // spawnPoint is set to the showcase corridor near the top of this method.
  }

  /** Sky Garden Run: build the designed course laid out in AdventureLayout.ts. */
  private async createAdventureCourse(originZ: number): Promise<void> {
    const at = (local: CourseVec) => {
      const world = adventureToWorld(local, originZ);
      return new THREE.Vector3(world.x, world.y, world.z);
    };
    const materials = new Map<string, THREE.Material>();
    const materialFor = (color: AdventurePlatform["color"]) => {
      let material = materials.get(color);
      if (!material) {
        material = createToyMaterial(TOY_PALETTE[color], {
          tiled: true,
          maxAnisotropy: this.maxAnisotropy,
          roughness: 0.46,
        });
        materials.set(color, material);
      }
      return material;
    };

    const dress = (object: THREE.Object3D, position: THREE.Vector3): void => {
      object.position.copy(position);
      this.scene.add(object);
      this.meshes.push(object);
    };

    [...ADVENTURE_PLATFORMS, ADVENTURE_SECRET_ISLAND].forEach((platform, index) => {
      const size = new THREE.Vector3(...platform.size);
      const top = at(platform.top);
      const center = top.clone();
      center.y -= size.y / 2;
      const name = `Adventure${platform.name}`;
      if (platform.ride) {
        const { axis, speed, amplitude } = platform.ride;
        this.createKinematicPlatform(name, size, center, axis, speed, amplitude, materialFor(platform.color));
        return;
      }
      this.createFixedStaticBox(name, size, center, new THREE.Euler(), materialFor(platform.color));
      if (platform.dressing === "plain") return;
      // A soft rim and a rock underneath turn the slab into a floating island.
      dress(createIslandRim(size.x, size.z, TOY_PALETTE[platform.color]), top);
      dress(createIslandUnderside(size.x, size.z, 31 + index * 7), new THREE.Vector3(top.x, top.y - size.y, top.z));
    });
    await this.yieldProgress(0.8);

    // The run down from the lookout.
    {
      const from = at(ADVENTURE_RAMP.from);
      const to = at(ADVENTURE_RAMP.to);
      const slope = Math.atan2(from.y - to.y, from.z - to.z);
      const center = from.clone().add(to).multiplyScalar(0.5);
      center.y -= (ADVENTURE_RAMP.thickness / 2) * Math.cos(slope);
      center.z += (ADVENTURE_RAMP.thickness / 2) * Math.sin(slope);
      this.createStaticRamp(
        "AdventureRamp",
        new THREE.Vector3(ADVENTURE_RAMP.width, ADVENTURE_RAMP.thickness, from.distanceTo(to)),
        center,
        new THREE.Euler(-slope, 0, 0),
        materialFor("sunny"),
      );
    }
    this.createCrouchCourse(at(ADVENTURE_TUNNEL), materialFor("coral"));
    this.createLadder(
      "AdventureLadder",
      at(ADVENTURE_LADDER.base),
      ADVENTURE_LADDER.height,
      createToyMaterial(TOY_PALETTE.white, { roughness: 0.4 }),
    );

    const crateMat = new THREE.MeshPhysicalMaterial({
      color: 0x4fa8d8,
      roughness: 0.3,
      clearcoat: 1,
      clearcoatRoughness: 0.05,
    });
    const crate = ADVENTURE_CRATE.size;
    this.createDynamicBox(
      "AdventureCrate",
      at(ADVENTURE_CRATE.position),
      new THREE.Vector3(crate, crate, crate),
      crateMat,
      {
        grabbable: true,
        grabWeight: 0.6,
        mass: 30,
        linearDamping: 0.56,
        angularDamping: 1.2,
      },
    );
    for (const trampoline of ADVENTURE_TRAMPOLINES) this.createTrampoline(at(trampoline));
    for (const sign of ADVENTURE_SIGNS) {
      this.createSectionLabel(sign.text, at(sign.position), sign.width, 2.25);
    }

    // Planting, gates and balloons.
    ADVENTURE_SCENERY.forEach(([kind, position, size], index) => {
      const where = at(position);
      const seed = 101 + index * 13;
      if (kind === "tree" || kind === "pine") {
        dress(kind === "tree" ? createRoundTree(size, seed) : createPineTree(size, seed), where);
        this.addFixedCylinder(new THREE.Vector3(where.x, where.y + size * 0.22, where.z), size * 0.07, size * 0.22);
      } else if (kind === "bush") {
        dress(createGardenBush(size, seed), where);
      } else {
        dress(createFlowerPatch(size, Math.round(10 + size * 12), seed), where);
      }
    });
    for (const gate of ADVENTURE_GATES) dress(createGate(gate.width, 3.3, TOY_PALETTE.coral), at(gate.position));
    ADVENTURE_BALLOONS.forEach(([position, color], index) => {
      dress(createBalloon(TOY_PALETTE[color], index + 1), at(position));
    });

    // The garden is the creature bay's navmesh platform; its walking surface sits 0.07 m
    // above the height the bay builder is given.
    const garden = at(ADVENTURE_GARDEN_CENTER);
    await this.createNavcatBay(garden.z, garden.y - 0.07);
  }

  private registerAnimatedMaterial(mat: THREE.MeshStandardMaterial, baseIntensity: number, speed: number): void {
    this.animatedMaterialsArr.push({ mat, baseIntensity, speed });
  }

  private createShowcasePropMaterial(
    preset: "frosted-sphere" | "reactor-sphere" | "matte-panel" | "gloss-panel",
    color: number,
    emissive: number,
  ): THREE.MeshPhysicalMaterial {
    switch (preset) {
      case "frosted-sphere":
        return new THREE.MeshPhysicalMaterial({
          color,
          roughness: 0.22,
          metalness: 0.0,
          transmission: 0.76,
          thickness: 0.38,
          ior: 1.26,
          clearcoat: 0.42,
          clearcoatRoughness: 0.16,
          emissive,
          emissiveIntensity: 0.12,
        });
      case "reactor-sphere":
        return new THREE.MeshPhysicalMaterial({
          color,
          roughness: 0.14,
          metalness: 0.08,
          clearcoat: 1.0,
          clearcoatRoughness: 0.05,
          iridescence: 0.28,
          iridescenceIOR: 1.24,
          emissive,
          emissiveIntensity: 0.22,
        });
      case "matte-panel":
        return new THREE.MeshPhysicalMaterial({
          color,
          roughness: 0.72,
          metalness: 0.05,
          clearcoat: 0.14,
          clearcoatRoughness: 0.3,
          emissive,
          emissiveIntensity: 0.12,
        });
      default:
        return new THREE.MeshPhysicalMaterial({
          color,
          roughness: 0.28,
          metalness: 0.12,
          clearcoat: 0.9,
          clearcoatRoughness: 0.09,
          emissive,
          emissiveIntensity: 0.16,
        });
    }
  }

  private createDynamicBox(
    name: string,
    position: THREE.Vector3,
    size: THREE.Vector3,
    material: THREE.Material,
    options?: {
      grabbable?: boolean;
      grabWeight?: number;
      mass?: number;
      linearDamping?: number;
      angularDamping?: number;
      friction?: number;
      restitution?: number;
      rotation?: THREE.Euler;
      rounded?: boolean;
      roundness?: number;
    },
  ): void {
    const geometry = options?.rounded
      ? new RoundedBoxGeometry(size.x, size.y, size.z, 4, options.roundness ?? Math.min(size.x, size.y, size.z) * 0.12)
      : new THREE.BoxGeometry(size.x, size.y, size.z);
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.copy(position);
    if (options?.rotation) {
      mesh.rotation.copy(options.rotation);
    }
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.name = `${name}_dyn`;
    mesh.userData.grabbable = options?.grabbable === true;
    mesh.userData.debugName = name;
    if (options?.grabWeight != null) mesh.userData.grabWeight = options.grabWeight;
    this.scene.add(mesh);
    this.meshes.push(mesh);

    const bodyDesc = RAPIER.RigidBodyDesc.dynamic()
      .setLinearDamping(options?.linearDamping ?? 0.18)
      .setAngularDamping(options?.angularDamping ?? 0.45)
      .setTranslation(position.x, position.y, position.z);
    if (options?.rotation) {
      const quat = new THREE.Quaternion().setFromEuler(options.rotation);
      bodyDesc.setRotation({ x: quat.x, y: quat.y, z: quat.z, w: quat.w });
    }
    const body = this.physicsWorld.world.createRigidBody(bodyDesc);
    body.userData = { kind: "showcase-prop", name };
    body.enableCcd(true);
    const colliderDesc = RAPIER.ColliderDesc.cuboid(size.x / 2, size.y / 2, size.z / 2)
      .setFriction(options?.friction ?? 0.7)
      .setRestitution(options?.restitution ?? 0.05)
      .setCollisionGroups(COLLISION_GROUP_WORLD);
    if (options?.mass != null) {
      colliderDesc.setMass(options.mass);
    }
    const collider = this.physicsWorld.world.createCollider(colliderDesc, body);

    this.bodies.push(body);
    this.colliders.push(collider);
    this.dynamicBodiesArr.push({
      mesh,
      body,
      prevPos: new THREE.Vector3(),
      currPos: new THREE.Vector3(),
      prevQuat: new THREE.Quaternion(),
      currQuat: new THREE.Quaternion(),
      hasPose: false,
    });
  }

  private createDynamicSphere(
    name: string,
    position: THREE.Vector3,
    radius: number,
    material: THREE.Material,
    options?: {
      mass?: number;
      linearDamping?: number;
      angularDamping?: number;
      restitution?: number;
      friction?: number;
    },
  ): void {
    const mesh = new THREE.Mesh(new THREE.SphereGeometry(radius, 24, 20), material);
    mesh.position.copy(position);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.name = `${name}_dyn`;
    mesh.userData.debugName = name;
    this.scene.add(mesh);
    this.meshes.push(mesh);

    const bodyDesc = RAPIER.RigidBodyDesc.dynamic()
      .setLinearDamping(options?.linearDamping ?? 0.14)
      .setAngularDamping(options?.angularDamping ?? 0.3)
      .setTranslation(position.x, position.y, position.z);
    const body = this.physicsWorld.world.createRigidBody(bodyDesc);
    body.userData = { kind: "showcase-prop", name };
    body.enableCcd(true);
    const colliderDesc = RAPIER.ColliderDesc.ball(radius)
      .setFriction(options?.friction ?? 0.64)
      .setRestitution(options?.restitution ?? 0.12)
      .setCollisionGroups(COLLISION_GROUP_WORLD);
    if (options?.mass != null) {
      colliderDesc.setMass(options.mass);
    }
    const collider = this.physicsWorld.world.createCollider(colliderDesc, body);

    this.bodies.push(body);
    this.colliders.push(collider);
    this.dynamicBodiesArr.push({
      mesh,
      body,
      prevPos: new THREE.Vector3(),
      currPos: new THREE.Vector3(),
      prevQuat: new THREE.Quaternion(),
      currQuat: new THREE.Quaternion(),
      hasPose: false,
    });
  }

  private createStepsPhysicsPlayground(zSteps: number, bayTopY: number): void {
    const rollerBeachMat = this.createShowcasePropMaterial("frosted-sphere", 0x8adfff, 0x5fd3ff);
    const rollerPinballMat = this.createShowcasePropMaterial("reactor-sphere", 0x6f81ff, 0xff72ba);
    const cubeMat = this.createShowcasePropMaterial("gloss-panel", 0x2e475e, 0x78d8ff);
    const slabMat = this.createShowcasePropMaterial("matte-panel", 0x35363c, 0xffab59);
    this.registerAnimatedMaterial(rollerPinballMat, 0.22, 2.2);
    this.registerAnimatedMaterial(cubeMat, 0.16, 1.7);
    this.registerAnimatedMaterial(slabMat, 0.14, 1.9);

    this.createDynamicSphere(
      "StepsRollerA",
      new THREE.Vector3(15.6, bayTopY + 1.3, zSteps + 1.4),
      0.72,
      rollerBeachMat,
      { mass: 9, linearDamping: 0.1, angularDamping: 0.12, restitution: 0.16 },
    );
    this.createDynamicSphere(
      "StepsRollerB",
      new THREE.Vector3(18.5, bayTopY + 1.35, zSteps + 2.5),
      0.62,
      rollerPinballMat,
      { mass: 7.5, linearDamping: 0.1, angularDamping: 0.12, restitution: 0.14 },
    );
    this.createDynamicBox(
      "StepsPanelCube",
      new THREE.Vector3(16.9, bayTopY + 1.05, zSteps + 2.05),
      new THREE.Vector3(1.15, 1.15, 1.15),
      cubeMat,
      { mass: 14, linearDamping: 0.28, angularDamping: 0.82, rounded: true, roundness: 0.16 },
    );
    this.createDynamicBox(
      "StepsSignalSlab",
      new THREE.Vector3(19.2, bayTopY + 1.22, zSteps + 0.7),
      new THREE.Vector3(0.4, 2.05, 1.55),
      slabMat,
      {
        mass: 18,
        linearDamping: 0.42,
        angularDamping: 0.96,
        restitution: 0.08,
        rotation: new THREE.Euler(0, 0.28, 0),
        rounded: true,
        roundness: 0.08,
      },
    );
  }

  /**
   * Race-track kerb around a rectangular floor (top centre `floorTop`): coral and white
   * rounded blocks on top of four fixed walls, so cars bump back instead of driving off.
   */
  private createArenaKerb(floorTop: THREE.Vector3, halfX: number, halfZ: number): void {
    const height = 0.6;
    const depth = 0.9;
    const block = 2;
    const inset = depth / 2;
    const sides = [
      { along: "x", length: halfX * 2, x: 0, z: floorTop.z - halfZ + inset },
      { along: "x", length: halfX * 2, x: 0, z: floorTop.z + halfZ - inset },
      { along: "z", length: halfZ * 2 - depth * 2, x: -halfX + inset, z: floorTop.z },
      { along: "z", length: halfZ * 2 - depth * 2, x: halfX - inset, z: floorTop.z },
    ] as const;

    const placements: { position: THREE.Vector3; alongZ: boolean }[][] = [[], []];
    for (const side of sides) {
      const size =
        side.along === "x"
          ? new THREE.Vector3(side.length, height, depth)
          : new THREE.Vector3(depth, height, side.length);
      const center = new THREE.Vector3(side.x, floorTop.y + height / 2, side.z);
      const body = this.physicsWorld.world.createRigidBody(
        RAPIER.RigidBodyDesc.fixed().setTranslation(center.x, center.y, center.z),
      );
      body.userData = { kind: "showcase-static" };
      this.colliders.push(
        this.physicsWorld.world.createCollider(
          RAPIER.ColliderDesc.cuboid(size.x / 2, size.y / 2, size.z / 2)
            .setFriction(0.4)
            .setRestitution(0.3)
            .setCollisionGroups(COLLISION_GROUP_WORLD),
          body,
        ),
      );
      this.bodies.push(body);

      const count = Math.round(side.length / block);
      const step = side.length / count;
      for (let i = 0; i < count; i++) {
        const offset = -side.length / 2 + step * (i + 0.5);
        const position =
          side.along === "x"
            ? new THREE.Vector3(offset, center.y, center.z)
            : new THREE.Vector3(center.x, center.y, center.z + offset);
        placements[i % 2].push({ position, alongZ: side.along === "z" });
      }
    }

    const geometry = new RoundedBoxGeometry(block - 0.04, height, depth, 2, 0.12);
    const colors = [TOY_PALETTE.coral, TOY_PALETTE.white];
    placements.forEach((positions, colorIndex) => {
      const kerb = new THREE.InstancedMesh(
        geometry,
        createToyMaterial(colors[colorIndex], { roughness: 0.36 }),
        positions.length,
      );
      const matrix = new THREE.Matrix4();
      const quarterTurn = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI / 2);
      const identity = new THREE.Quaternion();
      const unit = new THREE.Vector3(1, 1, 1);
      positions.forEach(({ position, alongZ }, i) => {
        // Blocks are modelled along X; the Z-running sides turn them a quarter.
        matrix.compose(position, alongZ ? quarterTurn : identity, unit);
        kerb.setMatrixAt(i, matrix);
      });
      kerb.name = colorIndex === 0 ? "ArenaKerbCoral" : "ArenaKerbWhite";
      kerb.castShadow = true;
      kerb.receiveShadow = true;
      this.scene.add(kerb);
      this.meshes.push(kerb);
    });
  }

  private createVehicleCrashPlayground(zVehicles: number, bayTopY: number): void {
    const cubeMat = this.createShowcasePropMaterial("gloss-panel", 0x35516e, 0x86deff);
    const targetSphereMat = this.createShowcasePropMaterial("frosted-sphere", 0x8dd9ff, 0xffbf6e);
    const reactorSphereMat = this.createShowcasePropMaterial("reactor-sphere", 0x6b75ff, 0x8effdf);
    const wallMat = this.createShowcasePropMaterial("matte-panel", 0x39332d, 0xff9d52);
    this.registerAnimatedMaterial(cubeMat, 0.18, 1.8);
    this.registerAnimatedMaterial(targetSphereMat, 0.14, 2.1);
    this.registerAnimatedMaterial(reactorSphereMat, 0.24, 1.9);
    this.registerAnimatedMaterial(wallMat, 0.12, 1.6);

    this.createDynamicBox(
      "CrashCubeA",
      new THREE.Vector3(-2.5, bayTopY + 0.72, zVehicles - 3.4),
      new THREE.Vector3(1.25, 1.25, 1.25),
      cubeMat,
      {
        mass: 7.5,
        linearDamping: 0.12,
        angularDamping: 0.32,
        friction: 0.32,
        restitution: 0.16,
        rounded: true,
        roundness: 0.18,
      },
    );
    this.createDynamicBox(
      "CrashCubeB",
      new THREE.Vector3(0.2, bayTopY + 0.62, zVehicles - 6.0),
      new THREE.Vector3(1.05, 1.05, 1.05),
      cubeMat,
      {
        mass: 5.8,
        linearDamping: 0.1,
        angularDamping: 0.28,
        friction: 0.28,
        restitution: 0.18,
        rounded: true,
        roundness: 0.14,
      },
    );
    this.createDynamicBox(
      "CrashCubeC",
      new THREE.Vector3(2.9, bayTopY + 0.82, zVehicles - 4.6),
      new THREE.Vector3(1.45, 1.45, 1.45),
      cubeMat,
      {
        mass: 9.6,
        linearDamping: 0.14,
        angularDamping: 0.36,
        friction: 0.34,
        restitution: 0.14,
        rounded: true,
        roundness: 0.2,
      },
    );
    this.createDynamicSphere(
      "CrashSphereA",
      new THREE.Vector3(-5.2, bayTopY + 0.74, zVehicles - 7.2),
      0.74,
      targetSphereMat,
      { mass: 3.6, linearDamping: 0.04, angularDamping: 0.06, restitution: 0.42, friction: 0.22 },
    );
    this.createDynamicSphere(
      "CrashSphereB",
      new THREE.Vector3(5.1, bayTopY + 0.88, zVehicles - 8.1),
      0.88,
      reactorSphereMat,
      { mass: 4.8, linearDamping: 0.05, angularDamping: 0.08, restitution: 0.36, friction: 0.24 },
    );
    this.createDynamicBox(
      "CrashWallA",
      new THREE.Vector3(-0.9, bayTopY + 1.16, zVehicles - 9.1),
      new THREE.Vector3(0.42, 2.15, 1.95),
      wallMat,
      {
        mass: 10.5,
        linearDamping: 0.18,
        angularDamping: 0.42,
        friction: 0.36,
        restitution: 0.14,
        rotation: new THREE.Euler(0, 0.34, 0),
        rounded: true,
        roundness: 0.08,
      },
    );
    this.createDynamicBox(
      "CrashWallB",
      new THREE.Vector3(2.8, bayTopY + 1.04, zVehicles - 11.0),
      new THREE.Vector3(0.36, 1.95, 1.5),
      wallMat,
      {
        mass: 8.4,
        linearDamping: 0.16,
        angularDamping: 0.38,
        friction: 0.34,
        restitution: 0.16,
        rotation: new THREE.Euler(0, -0.22, 0),
        rounded: true,
        roundness: 0.07,
      },
    );
  }

  private createMaterialsPhysicsProps(base: THREE.Vector3, bayWidth: number): void {
    const edgeX = Math.max(18, bayWidth * 0.36);
    const glassMat = this.createShowcasePropMaterial("frosted-sphere", 0xbfe9ff, 0x72e7ef);
    const panelMat = this.createShowcasePropMaterial("gloss-panel", 0x5b6070, 0xc698ff);
    const wallMat = this.createShowcasePropMaterial("matte-panel", 0x293445, 0x9de88c);
    this.registerAnimatedMaterial(glassMat, 0.12, 1.4);
    this.registerAnimatedMaterial(panelMat, 0.16, 1.8);
    this.registerAnimatedMaterial(wallMat, 0.12, 1.7);

    this.createDynamicSphere(
      "MaterialsGlassOrb",
      new THREE.Vector3(-edgeX, base.y + 0.78, base.z + 4.35),
      0.78,
      glassMat,
      { mass: 10.5, linearDamping: 0.1, angularDamping: 0.14, restitution: 0.18, friction: 0.3 },
    );
    this.createDynamicBox(
      "MaterialsIridescentCube",
      new THREE.Vector3(edgeX, base.y + 0.82, base.z - 4.25),
      new THREE.Vector3(1.2, 1.2, 1.2),
      panelMat,
      { mass: 18, linearDamping: 0.26, angularDamping: 0.78, rounded: true, roundness: 0.14 },
    );
    this.createDynamicBox(
      "MaterialsSignalWall",
      new THREE.Vector3(edgeX - 1.4, base.y + 1.08, base.z + 4.9),
      new THREE.Vector3(0.38, 2.05, 1.2),
      wallMat,
      {
        mass: 19,
        linearDamping: 0.42,
        angularDamping: 0.98,
        restitution: 0.05,
        rotation: new THREE.Euler(0, -0.32, 0),
        rounded: true,
        roundness: 0.07,
      },
    );
  }

  private createStaircase(
    base: THREE.Vector3,
    stepCount: number,
    rise: number,
    run: number,
    width: number,
    material: THREE.Material,
  ): void {
    for (let i = 0; i < stepCount; i++) {
      const y = base.y + rise * i + rise * 0.5;
      const z = base.z + run * i + run * 0.5;
      const step = new THREE.Mesh(new THREE.BoxGeometry(width, rise, run), material);
      step.position.set(base.x, y, z);
      step.castShadow = true;
      step.receiveShadow = true;
      step.name = `StairStep${i}_col`;
      this.scene.add(step);
      this.meshes.push(step);
      step.updateWorldMatrix(true, false);
      this.colliders.push(this.colliderFactory.createTrimesh(step));
    }
  }

  private createCrouchCourse(base: THREE.Vector3, material: THREE.Material): void {
    const roofY = base.y + 1.29;
    const wallY = base.y + 0.66;
    const gateY = base.y + 1.28;

    // Replace simple boxes with an arched/angular sci-fi tunnel structure
    // For colliders we still use boxes as they are simple
    this.createStaticColliderBox(
      "CrouchRoof_col",
      new THREE.Vector3(2.8, 0.14, 9.6),
      new THREE.Vector3(base.x, roofY, base.z),
      material,
    );
    this.createStaticColliderBox(
      "CrouchWallL_col",
      new THREE.Vector3(0.18, 1.32, 9.6),
      new THREE.Vector3(base.x - 1.4, wallY, base.z),
      material,
    );
    this.createStaticColliderBox(
      "CrouchWallR_col",
      new THREE.Vector3(0.18, 1.32, 9.6),
      new THREE.Vector3(base.x + 1.4, wallY, base.z),
      material,
    );
    this.createStaticColliderBox(
      "CrouchCeilingGate_col",
      new THREE.Vector3(2.8, 0.24, 0.36),
      new THREE.Vector3(base.x, gateY, base.z - 5.04),
      material,
    );
    this.createStaticColliderBox(
      "CrouchCeilingGateOut_col",
      new THREE.Vector3(2.8, 0.24, 0.36),
      new THREE.Vector3(base.x, gateY, base.z + 5.04),
      material,
    );

    // Visual embellishments (sci-fi arches)
    const archMat = new THREE.MeshStandardMaterial({
      color: 0x222222,
      metalness: 0.15,
      roughness: 0.6,
      emissive: 0x0088ff,
      emissiveIntensity: 1.5,
    });
    for (let zOffset = -4; zOffset <= 4; zOffset += 2) {
      const arch = new THREE.Mesh(new THREE.BoxGeometry(3.0, 0.1, 0.2), archMat);
      arch.position.set(base.x, base.y + 1.4, base.z + zOffset);
      this.scene.add(arch);
      this.meshes.push(arch);
      const sideL = new THREE.Mesh(new THREE.BoxGeometry(0.2, 1.5, 0.2), archMat);
      sideL.position.set(base.x - 1.4, base.y + 0.75, base.z + zOffset);
      this.scene.add(sideL);
      this.meshes.push(sideL);
      const sideR = new THREE.Mesh(new THREE.BoxGeometry(0.2, 1.5, 0.2), archMat);
      sideR.position.set(base.x + 1.4, base.y + 0.75, base.z + zOffset);
      this.scene.add(sideR);
      this.meshes.push(sideR);
    }
  }

  private createDoubleJumpCourse(base: THREE.Vector3, material: THREE.Material): void {
    this.createStaticColliderBox(
      "DoubleJumpStep0_col",
      new THREE.Vector3(3.2, 0.5, 3.2),
      new THREE.Vector3(base.x, base.y + 0.25, base.z),
      material,
    );
    this.createStaticColliderBox(
      "DoubleJumpStep1_col",
      new THREE.Vector3(2.8, 0.45, 2.8),
      new THREE.Vector3(base.x + 3.2, base.y + 1.3, base.z),
      material,
    );
    this.createStaticColliderBox(
      "DoubleJumpStep2_col",
      new THREE.Vector3(2.6, 0.45, 2.6),
      new THREE.Vector3(base.x + 6.3, base.y + 2.9, base.z),
      material,
    );
    this.createStaticColliderBox(
      "DoubleJumpStep3_col",
      new THREE.Vector3(3.8, 0.5, 3.8),
      new THREE.Vector3(base.x + 10.2, base.y + 4.1, base.z),
      material,
    );
  }

  private createStaticColliderBox(
    name: string,
    size: THREE.Vector3,
    position: THREE.Vector3,
    material: THREE.Material,
  ): void {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(size.x, size.y, size.z), material);
    mesh.position.copy(position);
    mesh.name = name;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    this.scene.add(mesh);
    this.meshes.push(mesh);
    mesh.updateWorldMatrix(true, false);
    this.colliders.push(this.colliderFactory.createTrimesh(mesh));
  }

  private createLadder(name: string, base: THREE.Vector3, height: number, material: THREE.Material): void {
    const railGeom = new THREE.BoxGeometry(0.12, height, 0.12);
    const rungGeom = new THREE.BoxGeometry(1.2, 0.08, 0.1);
    const leftRail = new THREE.Mesh(railGeom, material);
    const rightRail = new THREE.Mesh(railGeom, material);
    leftRail.position.set(base.x - 0.6, base.y + height * 0.5, base.z);
    rightRail.position.set(base.x + 0.6, base.y + height * 0.5, base.z);
    leftRail.castShadow = true;
    rightRail.castShadow = true;
    leftRail.receiveShadow = true;
    rightRail.receiveShadow = true;
    this.scene.add(leftRail);
    this.scene.add(rightRail);
    this.meshes.push(leftRail, rightRail);

    const rungCount = Math.max(4, Math.floor(height / 0.45));
    for (let i = 0; i < rungCount; i++) {
      const rung = new THREE.Mesh(rungGeom, material);
      rung.position.set(base.x, base.y + 0.4 + (i * (height - 0.7)) / (rungCount - 1), base.z);
      rung.castShadow = true;
      rung.receiveShadow = true;
      rung.name = `${name}_rung_${i}`;
      this.scene.add(rung);
      this.meshes.push(rung);
    }

    const ladderBody = this.physicsWorld.world.createRigidBody(
      RAPIER.RigidBodyDesc.fixed().setTranslation(base.x, base.y + height * 0.5, base.z - 0.1),
    );
    const ladderCollider = this.physicsWorld.world.createCollider(
      RAPIER.ColliderDesc.cuboid(0.8, height * 0.5, 0.08)
        .setFriction(0.7)
        .setCollisionGroups(COLLISION_GROUP_WORLD),
      ladderBody,
    );
    this.bodies.push(ladderBody);
    this.colliders.push(ladderCollider);

    const ladderZone = new THREE.Box3(
      new THREE.Vector3(base.x - 1.1, base.y - 0.2, base.z - 0.9),
      new THREE.Vector3(base.x + 1.1, base.y + height + 0.4, base.z + 0.9),
    );
    this.ladderZonesArr.push(ladderZone);
  }

  private createSpinningToy(position: THREE.Vector3, material: THREE.Material): void {
    // Truncated cone visual (cylinderGeometry [2.5, 0.2, 0.5]).
    const mesh = new THREE.Mesh(new THREE.CylinderGeometry(2.5, 0.2, 0.5, 24), material);
    mesh.position.copy(position);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.name = "SpinningToy_dyn";
    this.scene.add(mesh);
    this.meshes.push(mesh);

    const bodyDesc = RAPIER.RigidBodyDesc.dynamic().setTranslation(position.x, position.y, position.z);
    const body = this.physicsWorld.world.createRigidBody(bodyDesc);
    body.enableCcd(true);

    // Compound collider: thin cylinder stem + ball at center (mass ~1.24)
    const stemDesc = RAPIER.ColliderDesc.cylinder(0.03, 2.5)
      .setTranslation(0, 0.25, 0)
      .setDensity(0)
      .setCollisionGroups(COLLISION_GROUP_WORLD);
    const ballDesc = RAPIER.ColliderDesc.ball(0.25).setDensity(0).setCollisionGroups(COLLISION_GROUP_WORLD);
    const stemCollider = this.physicsWorld.world.createCollider(stemDesc, body);
    const ballCollider = this.physicsWorld.world.createCollider(ballDesc, body);
    body.setAdditionalMass(1.24, true);

    this.bodies.push(body);
    this.colliders.push(stemCollider);
    this.colliders.push(ballCollider);
    this.dynamicBodiesArr.push({
      mesh,
      body,
      prevPos: new THREE.Vector3(),
      currPos: new THREE.Vector3(),
      prevQuat: new THREE.Quaternion(),
      currQuat: new THREE.Quaternion(),
      hasPose: false,
    });
  }

  private createKinematicPlatform(
    name: string,
    size: THREE.Vector3,
    base: THREE.Vector3,
    mode: "x" | "y" | "rotateY" | "rotateX" | "xy" | "yRotate",
    speed: number,
    amplitude: number,
    material: THREE.Material,
    extraUserData?: Record<string, unknown>,
  ): void {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(size.x, size.y, size.z), material);
    mesh.position.copy(base);
    mesh.name = `${name}_col`;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    this.scene.add(mesh);
    this.meshes.push(mesh);

    const bodyDesc = RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(base.x, base.y, base.z);
    const body = this.physicsWorld.world.createRigidBody(bodyDesc);
    body.userData = {
      kind: "moving-platform",
      platformLinearVelocity: { x: 0, y: 0, z: 0 },
      platformAngularVelocity: { x: 0, y: 0, z: 0 },
      ...extraUserData,
    };
    const colliderDesc = RAPIER.ColliderDesc.cuboid(size.x / 2, size.y / 2, size.z / 2)
      .setFriction(0.8)
      .setCollisionGroups(COLLISION_GROUP_WORLD);
    const collider = this.physicsWorld.world.createCollider(colliderDesc, body);

    this.bodies.push(body);
    this.colliders.push(collider);
    this.movingPlatformsArr.push({
      mesh,
      body,
      base: base.clone(),
      mode,
      speed,
      amplitude,
      rotationOffset: new THREE.Euler(0, 0, 0),
      lastPosition: base.clone(),
      lastRotX: 0,
      lastRotY: 0,
      linearVelocity: new THREE.Vector3(),
      angularVelocity: new THREE.Vector3(),
    });
  }

  private createBayAccessRamps(zCenter: number, bayWidth: number, bayTopY: number, stationColor: number): void {
    const hallFloorTopY = -1.0;
    const rise = bayTopY - hallFloorTopY;
    const rampRun = 3.1;
    const rampThickness = 0.1;
    const rampAngle = Math.atan2(rise, rampRun);
    const rampCenterY = hallFloorTopY + rise * 0.5 - 0.03;
    const overlap = 0.01;
    const edgeInset = 0.35;
    const longitudinalSize = new THREE.Vector3(bayWidth - edgeInset * 2, rampThickness, rampRun);
    // Same bevelled tiles as the pedestal so ramp and stage read as one piece.
    const rampMaterial = createToyMaterial(stationColor, {
      tiled: true,
      maxAnisotropy: this.maxAnisotropy,
      roughness: 0.44,
    });

    this.createStaticRamp(
      `ShowcaseBayRamp_N_${zCenter}`,
      longitudinalSize,
      new THREE.Vector3(0, rampCenterY, zCenter + SHOWCASE_LAYOUT.bay.pedestalLength * 0.5 + rampRun * 0.5 - overlap),
      new THREE.Euler(rampAngle, 0, 0),
      rampMaterial,
    );
    this.createStaticRamp(
      `ShowcaseBayRamp_S_${zCenter}`,
      longitudinalSize,
      new THREE.Vector3(0, rampCenterY, zCenter - SHOWCASE_LAYOUT.bay.pedestalLength * 0.5 - rampRun * 0.5 + overlap),
      new THREE.Euler(-rampAngle, 0, 0),
      rampMaterial,
    );
  }

  private createStaticRamp(
    name: string,
    size: THREE.Vector3,
    position: THREE.Vector3,
    rotation: THREE.Euler,
    material: THREE.Material,
  ): void {
    this.createFixedStaticBox(name, size, position, rotation, material, "showcase-ramp");
  }

  /** Invisible fixed cylinder collider (for tops of round props such as mushroom caps). */
  private addFixedCylinder(center: THREE.Vector3, radius: number, halfHeight: number): void {
    const body = this.physicsWorld.world.createRigidBody(
      RAPIER.RigidBodyDesc.fixed().setTranslation(center.x, center.y, center.z),
    );
    body.userData = { kind: "showcase-static" };
    const collider = this.physicsWorld.world.createCollider(
      RAPIER.ColliderDesc.cylinder(halfHeight, radius).setCollisionGroups(COLLISION_GROUP_WORLD),
      body,
    );
    this.bodies.push(body);
    this.colliders.push(collider);
  }

  /** Toy trampoline: legs, a chunky rim and a dark mat. Bounces the hero via BouncePadSystem. */
  private createTrampoline(base: THREE.Vector3): void {
    const group = new THREE.Group();
    group.name = "Trampoline";
    group.position.copy(base);
    const height = 0.42;
    const legMat = createToyMaterial(TOY_PALETTE.white, { roughness: 0.4 });
    const rimMat = createToyMaterial(TOY_PALETTE.coral, { roughness: 0.3 });
    const matMat = createToyMaterial(TOY_PALETTE.charcoal, { roughness: 0.6 });
    const legGeometry = new THREE.CylinderGeometry(0.07, 0.09, height, 10);
    for (let i = 0; i < 4; i++) {
      const angle = (i / 4) * Math.PI * 2 + Math.PI / 4;
      const leg = new THREE.Mesh(legGeometry, legMat);
      leg.position.set(Math.cos(angle) * 0.85, height / 2, Math.sin(angle) * 0.85);
      group.add(leg);
    }
    const rim = new THREE.Mesh(new THREE.TorusGeometry(1, 0.13, 12, 40).rotateX(Math.PI / 2), rimMat);
    rim.position.y = height;
    const mat = new THREE.Mesh(new THREE.CylinderGeometry(0.92, 0.92, 0.05, 32), matMat);
    mat.position.y = height;
    group.add(rim, mat);
    group.traverse((child) => {
      if (child instanceof THREE.Mesh) {
        child.castShadow = true;
        child.receiveShadow = true;
      }
    });
    group.userData.bouncePad = { strength: 13.5, radius: 0.95 };
    this.scene.add(group);
    this.meshes.push(group);
    this.addFixedCylinder(new THREE.Vector3(base.x, base.y + height - 0.12, base.z), 1.05, 0.14);
  }

  private createFixedStaticBox(
    name: string,
    size: THREE.Vector3,
    position: THREE.Vector3,
    rotation: THREE.Euler,
    material: THREE.Material,
    kind = "showcase-static",
    extraUserData?: Record<string, unknown>,
  ): void {
    // Box-projected UVs keep tiled toy materials at 1 m per tile; untextured materials ignore them.
    const mesh = new THREE.Mesh(applyBoxProjectedUVs(new THREE.BoxGeometry(size.x, size.y, size.z), 1), material);
    mesh.name = `${name}_col`;
    mesh.position.copy(position);
    mesh.rotation.copy(rotation);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    this.scene.add(mesh);
    this.meshes.push(mesh);

    const quat = new THREE.Quaternion().setFromEuler(rotation);
    const bodyDesc = RAPIER.RigidBodyDesc.fixed()
      .setTranslation(position.x, position.y, position.z)
      .setRotation({ x: quat.x, y: quat.y, z: quat.z, w: quat.w });
    const body = this.physicsWorld.world.createRigidBody(bodyDesc);
    body.userData = { kind, ...extraUserData };
    const collider = this.physicsWorld.world.createCollider(
      RAPIER.ColliderDesc.cuboid(size.x * 0.5, size.y * 0.5, size.z * 0.5)
        .setFriction(0.8)
        .setCollisionGroups(COLLISION_GROUP_WORLD),
      body,
    );
    this.bodies.push(body);
    this.colliders.push(collider);
  }

  private createFloatingPlatform(
    name: string,
    size: THREE.Vector3,
    position: THREE.Vector3,
    material: THREE.Material,
    lockConfig?: { lockX: boolean; lockY: boolean; lockZ: boolean; rotX: boolean; rotY: boolean; rotZ: boolean },
    movingConfig?: { minX: number; maxX: number; speedX: number },
    extraUserData?: Record<string, unknown>,
  ): void {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(size.x, size.y, size.z), material);
    mesh.position.copy(position);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.name = `${name}_dyn`;
    this.scene.add(mesh);
    this.meshes.push(mesh);

    const bodyDesc = RAPIER.RigidBodyDesc.dynamic()
      .setTranslation(position.x, position.y, position.z)
      .setCanSleep(false);
    const body = this.physicsWorld.world.createRigidBody(bodyDesc);
    body.userData = {
      kind: "floating-platform",
      moving: movingConfig != null,
      ...extraUserData,
    };
    body.enableCcd(true);
    body.setLinearDamping(1.8);
    body.setAngularDamping(4.2);
    if (lockConfig) {
      body.setEnabledTranslations(!lockConfig.lockX, !lockConfig.lockY, !lockConfig.lockZ, true);
      body.setEnabledRotations(lockConfig.rotX, lockConfig.rotY, lockConfig.rotZ, true);
    } else {
      body.lockRotations(true, true);
    }

    const colliderDesc = RAPIER.ColliderDesc.cuboid(size.x / 2, size.y / 2, size.z / 2)
      .setFriction(0.8)
      .setDensity(0.2)
      .setCollisionGroups(COLLISION_GROUP_WORLD);
    const collider = this.physicsWorld.world.createCollider(colliderDesc, body);

    this.bodies.push(body);
    this.colliders.push(collider);
    this.dynamicBodiesArr.push({
      mesh,
      body,
      prevPos: new THREE.Vector3(),
      currPos: new THREE.Vector3(),
      prevQuat: new THREE.Quaternion(),
      currQuat: new THREE.Quaternion(),
      hasPose: false,
    });
    this.floatingPlatformsArr.push({
      mesh,
      body,
      rayLength: 2.5,
      floatingDistance: 1.2,
      springK: 9.0,
      dampingC: 1.8,
      moveRangeMinX: movingConfig?.minX,
      moveRangeMaxX: movingConfig?.maxX,
      moveSpeedX: movingConfig?.speedX,
      moveDirectionX: movingConfig ? 1 : undefined,
      moveAccelX: movingConfig ? 7.5 : undefined,
    });
  }

  private createKinematicDrum(
    name: string,
    base: THREE.Vector3,
    radius: number,
    length: number,
    mode: "rotateX" | "rotateY",
    speed: number,
    material: THREE.Material,
  ): void {
    const stripeCanvas = document.createElement("canvas");
    stripeCanvas.width = 256;
    stripeCanvas.height = 256;
    const sctx = stripeCanvas.getContext("2d")!;
    const stripeCount = 8;
    const stripeH = stripeCanvas.height / stripeCount;
    for (let i = 0; i < stripeCount; i++) {
      sctx.fillStyle = i % 2 === 0 ? "#ff4444" : "#ffffff";
      sctx.fillRect(0, i * stripeH, stripeCanvas.width, stripeH);
    }
    const stripeTex = new THREE.CanvasTexture(stripeCanvas);
    stripeTex.wrapS = THREE.RepeatWrapping;
    stripeTex.wrapT = THREE.RepeatWrapping;
    stripeTex.needsUpdate = true;

    const drumSourceMat = material as THREE.MeshPhysicalMaterial;
    const drumMat = new THREE.MeshPhysicalMaterial({
      map: stripeTex,
      roughness: drumSourceMat.roughness,
      metalness: drumSourceMat.metalness,
      clearcoat: drumSourceMat.clearcoat,
      clearcoatRoughness: drumSourceMat.clearcoatRoughness,
      emissive: drumSourceMat.emissive,
      emissiveIntensity: drumSourceMat.emissiveIntensity,
    });

    const mesh = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, length, 28), drumMat);
    mesh.position.copy(base);
    mesh.rotation.z = Math.PI / 2;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.name = `${name}_col`;
    this.scene.add(mesh);
    this.meshes.push(mesh);

    const startQuat = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0, Math.PI / 2));
    const bodyDesc = RAPIER.RigidBodyDesc.kinematicPositionBased()
      .setTranslation(base.x, base.y, base.z)
      .setRotation({ x: startQuat.x, y: startQuat.y, z: startQuat.z, w: startQuat.w });
    const body = this.physicsWorld.world.createRigidBody(bodyDesc);
    body.userData = {
      kind: "moving-platform",
      platformLinearVelocity: { x: 0, y: 0, z: 0 },
      platformAngularVelocity: { x: 0, y: 0, z: 0 },
    };
    const collider = this.physicsWorld.world.createCollider(
      RAPIER.ColliderDesc.cylinder(length * 0.5, radius)
        .setFriction(0.95)
        .setCollisionGroups(COLLISION_GROUP_WORLD),
      body,
    );

    this.bodies.push(body);
    this.colliders.push(collider);
    this.movingPlatformsArr.push({
      mesh,
      body,
      base: base.clone(),
      mode,
      speed,
      amplitude: 0,
      rotationOffset: new THREE.Euler(0, 0, Math.PI / 2),
      lastPosition: base.clone(),
      lastRotX: 0,
      lastRotY: 0,
      linearVelocity: new THREE.Vector3(),
      angularVelocity: new THREE.Vector3(),
    });
  }

  /**
   * Navigation showcase bay: creates a dedicated platform, generates a navmesh from it,
   * and spawns patrol agents constrained to the navigation station area.
   */
  private async createNavcatBay(zStation: number, bayTopY: number): Promise<void> {
    // Dedicated navigation platform: a toy garden the creatures are confined to.
    const platformWidth = 40;
    const platformDepth = 12; // fits within bay pedestal (bayLength = 14)
    const platformThickness = 0.12;
    const platformY = bayTopY + 0.01; // sits just above the bay pedestal
    const surfaceY = platformY + platformThickness / 2;

    const platformMat = createToyMaterial(0x7fd37a, { tiled: true, maxAnisotropy: this.maxAnisotropy, roughness: 0.6 });
    const navPlatform = new THREE.Mesh(
      applyBoxProjectedUVs(new THREE.BoxGeometry(platformWidth, platformThickness, platformDepth), 1),
      platformMat,
    );
    navPlatform.position.set(0, platformY, zStation);
    navPlatform.receiveShadow = true;
    navPlatform.name = "NavPlatform";
    this.scene.add(navPlatform);
    this.meshes.push(navPlatform);

    // --- Obstacles (carved out of the navmesh): hedges, toy-block walls and mushrooms ---
    const hedgeMat = createToyMaterial(0x2fb36b, { roughness: 0.7 });
    const blockMats = [
      createToyMaterial(TOY_PALETTE.sky, { roughness: 0.34 }),
      createToyMaterial(TOY_PALETTE.coral, { roughness: 0.34 }),
      createToyMaterial(TOY_PALETTE.sunny, { roughness: 0.34 }),
    ];
    const stemMat = createToyMaterial(TOY_PALETTE.cream, { roughness: 0.5 });
    const capMat = createToyMaterial(TOY_PALETTE.berry, { roughness: 0.32 });

    const obstacles: THREE.Mesh[] = [];
    const addObstacle = (mesh: THREE.Mesh, name: string) => {
      mesh.name = name;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      this.scene.add(mesh);
      this.meshes.push(mesh);
      obstacles.push(mesh);
    };
    const addWall = (name: string, material: THREE.Material, x: number, z: number, w: number, d: number, h: number) => {
      const radius = Math.min(w, d, h) * 0.3;
      const wall = new THREE.Mesh(new RoundedBoxGeometry(w, h, d, 3, radius), material);
      wall.position.set(x, surfaceY + h / 2, zStation + z);
      addObstacle(wall, name);
    };

    addWall("NavObstacle_HedgeA", hedgeMat, -3, -1, 4, 0.7, 1.1);
    addWall("NavObstacle_HedgeB", hedgeMat, -5, 0.6, 0.7, 3, 1.1);
    addWall("NavObstacle_HedgeC", hedgeMat, 12, 2.6, 5, 0.7, 1.1);
    addWall("NavObstacle_HedgeD", hedgeMat, -13, -3, 0.7, 4, 1.1);
    addWall("NavObstacle_BlocksA", blockMats[0], 5, -4, 5, 0.6, 1.2);
    addWall("NavObstacle_BlocksB", blockMats[1], -7, 3, 0.6, 4, 1.2);
    addWall("NavObstacle_BlocksC", blockMats[2], 15.5, -2, 0.6, 3, 1.2);

    // Mushrooms: a cream stem under a glossy cap. Only the stem blocks the navmesh; the cap is
    // high enough that agents path underneath its rim without being able to stand on it.
    const mushroomSpots: Array<[number, number]> = [
      [-4, -5],
      [6, 2],
      [-16, 4],
      [17.5, 4],
    ];
    for (const [i, [x, z]] of mushroomSpots.entries()) {
      const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.38, 0.5, 1.5, 16), stemMat);
      stem.position.set(x, surfaceY + 0.75, zStation + z);
      addObstacle(stem, `NavObstacle_Mushroom${i}`);
      const cap = new THREE.Mesh(new THREE.SphereGeometry(0.95, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2), capMat);
      cap.scale.y = 0.7;
      cap.position.set(x, surfaceY + 1.45, zStation + z);
      cap.castShadow = true;
      cap.name = `BounceMushroom${i}`;
      // Springy cap (BouncePadSystem) with a solid top to land on.
      cap.userData.bouncePad = { strength: 12, radius: 0.9 };
      this.scene.add(cap);
      this.meshes.push(cap);
      this.addFixedCylinder(new THREE.Vector3(x, surfaceY + 1.45 + 0.95 * 0.7 - 0.15, zStation + z), 0.9, 0.15);
    }

    // Ensure world matrices are up to date for geometry extraction
    navPlatform.updateWorldMatrix(true, false);
    for (const obs of obstacles) obs.updateWorldMatrix(true, false);

    // Add physics colliders so the player can't walk through obstacles
    for (const obs of obstacles) {
      this.colliders.push(this.colliderFactory.createTrimesh(obs));
    }

    // Create a padded invisible platform for navmesh generation.
    // walkableRadiusVoxels * cellSize = 2 * 0.15 = 0.3 erosion per side;
    // padding compensates so the resulting navmesh matches the visual platform.
    const erosionPad = 0.3;
    const navInputGeo = new THREE.BoxGeometry(
      platformWidth + erosionPad * 2,
      platformThickness,
      platformDepth + erosionPad * 2,
    );
    const navInputMesh = new THREE.Mesh(navInputGeo);
    navInputMesh.position.copy(navPlatform.position);
    navInputMesh.updateWorldMatrix(true, false);

    // Generate navmesh from padded platform + all obstacles.
    // Seed the flood fill at the platform center so disconnected obstacle-top
    // regions are pruned before any agents spawn.
    const seedPoint = new THREE.Vector3(0, surfaceY, zStation);
    this.navMeshManagerRef = new NavMeshManager();
    await this.navMeshManagerRef.generateAsync([navInputMesh, ...obstacles], seedPoint);
    navInputGeo.dispose();

    const navMesh = this.navMeshManagerRef.getNavMesh();
    if (!navMesh) {
      console.warn("[LevelManager] Failed to generate navmesh for navigation bay");
      return;
    }

    this.navDebugOverlayRef = new NavDebugOverlay(this.scene, this.navMeshManagerRef);
  }

  // ---------------------------------------------------------------------------
  // Visual polish helpers
  // ---------------------------------------------------------------------------

  /** Glowing cyan centerline running the full corridor length — Astro Bot guide light. */
  private addFloorCenterline(hallLength: number, centerZ: number): void {
    const mat = new THREE.MeshStandardMaterial({
      color: 0x00e5ff,
      emissive: 0x00e5ff,
      emissiveIntensity: 1.5,
      roughness: 0.0,
    });
    const strip = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.03, hallLength), mat);
    strip.position.set(0, -0.97, centerZ);
    strip.name = "FloorCenterline";
    strip.receiveShadow = false;
    strip.castShadow = false;
    this.scene.add(strip);
    this.meshes.push(strip);
  }

  /** Gentle floating dust motes throughout the corridor. */
  private addDustMotes(hallWidth: number, hallLength: number, centerZ: number): void {
    const circleTexture = this.createCircleTexture();
    const moteMat = new THREE.SpriteMaterial({
      color: 0xe0e8ff,
      map: circleTexture,
      transparent: true,
      opacity: 0.15,
      depthTest: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    moteMat.premultipliedAlpha = false;

    const count = 60;
    const halfW = hallWidth / 2 - 1;
    const halfL = hallLength / 2 - 2;

    for (let i = 0; i < count; i++) {
      const sprite = new THREE.Sprite(moteMat);
      const s = 0.08 + Math.random() * 0.15;
      sprite.scale.set(s, s, 1);
      const x = (Math.random() - 0.5) * 2 * halfW;
      const y = 0.5 + Math.random() * 5.5;
      const z = centerZ + (Math.random() - 0.5) * 2 * halfL;
      sprite.position.set(x, y, z);
      sprite.name = `DustMote_${i}`;
      sprite.renderOrder = 2;
      this.scene.add(sprite);
      this.meshes.push(sprite);
      this.dustMotesArr.push({
        sprite,
        origin: sprite.position.clone(),
        speed: 0.3 + Math.random() * 0.5,
        phase: Math.random() * Math.PI * 2,
      });
    }
  }

  private createSectionLabel(text: string, position: THREE.Vector3, scaleX = 9.6, scaleY = 2.7): void {
    const dpr = Math.max(1, Math.min(window.devicePixelRatio || 1, 2));
    const textureCacheKey = `${dpr}:${text}`;
    const cachedTexture = ProceduralBuilder.sectionLabelTextureTemplates.get(textureCacheKey);
    if (cachedTexture) {
      const texture = cachedTexture.clone();
      texture.anisotropy = this.maxAnisotropy;
      texture.needsUpdate = true;
      const material = new THREE.SpriteMaterial({
        map: texture,
        depthTest: true,
        depthWrite: false,
        transparent: true,
        opacity: 1,
      });
      material.premultipliedAlpha = false;
      material.blending = THREE.NormalBlending;
      const sprite = new THREE.Sprite(material);
      sprite.position.copy(position);
      sprite.scale.set(scaleX * 0.92, scaleY * 0.9, 1);
      sprite.name = `Label_${text.slice(0, 18)}`;
      sprite.renderOrder = 20;
      this.scene.add(sprite);
      this.meshes.push(sprite);
      return;
    }

    const logicalWidth = 1440;
    const logicalHeight = 420;
    const panelPad = 56;
    const canvas = document.createElement("canvas");
    canvas.width = Math.floor(logicalWidth * dpr);
    canvas.height = Math.floor(logicalHeight * dpr);
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const roundedRect = (x: number, y: number, width: number, height: number, radius: number): void => {
      const r = Math.min(radius, width * 0.5, height * 0.5);
      ctx.beginPath();
      ctx.moveTo(x + r, y);
      ctx.arcTo(x + width, y, x + width, y + height, r);
      ctx.arcTo(x + width, y + height, x, y + height, r);
      ctx.arcTo(x, y + height, x, y, r);
      ctx.arcTo(x, y, x + width, y, r);
      ctx.closePath();
    };

    ctx.clearRect(0, 0, logicalWidth, logicalHeight);
    const panelInset = panelPad + 32;
    const panelX = panelInset;
    const panelY = 104;
    const panelW = logicalWidth - panelInset * 2;
    const panelH = logicalHeight - 224;
    const panelRadius = 64;
    const ledge = 14;

    // Toy plaque: white face on a coral ledge with a soft drop shadow (matches the UI pills).
    ctx.save();
    roundedRect(panelX, panelY + ledge, panelW, panelH, panelRadius);
    ctx.shadowColor = "rgba(28, 39, 72, 0.28)";
    ctx.shadowBlur = 36;
    ctx.shadowOffsetY = 18;
    ctx.fillStyle = "#d93b48";
    ctx.fill();
    ctx.restore();
    roundedRect(panelX, panelY, panelW, panelH, panelRadius);
    ctx.fillStyle = "#ffffff";
    ctx.fill();

    const lines = text
      .split("\n")
      .map((s) => s.trim())
      .filter(Boolean);
    const title = lines[0] ?? "";
    const bodyLines = lines.slice(1);

    const titleFontPx = 84;
    const bodyFontPx = bodyLines.length > 0 ? 44 : 60;
    const titleLineHeight = titleFontPx * 1.05;
    const bodyLineHeight = bodyFontPx * 1.15;
    const titleFont = `700 ${titleFontPx}px ${SIGN_FONT_DISPLAY}`;
    const bodyFont = `700 ${bodyFontPx}px ${SIGN_FONT_BODY}`;

    // Measure widths to compute a single horizontal scale factor.
    ctx.textBaseline = "middle";
    ctx.textAlign = "center";
    const centerX = panelX + panelW / 2;
    const availableTextWidth = panelW - 120;
    ctx.font = titleFont;
    const titleWidth = ctx.measureText(title).width;
    ctx.font = bodyFont;
    const bodyWidths = bodyLines.map((l) => ctx.measureText(l).width);
    const maxLineWidth = Math.max(1, titleWidth, ...bodyWidths);
    const scaleFactor = Math.min(1, availableTextWidth / maxLineWidth);

    const totalHeight = titleLineHeight + bodyLineHeight * bodyLines.length;
    const startY = panelY + (panelH - totalHeight) / 2 + titleLineHeight / 2;

    ctx.save();
    ctx.translate(centerX, 0);
    ctx.scale(scaleFactor, 1);
    ctx.font = titleFont;
    ctx.fillStyle = "#1c2748";
    ctx.fillText(title, 0, startY);
    ctx.font = bodyFont;
    ctx.fillStyle = "#0fa3b8";
    const bodyStartY = startY + titleLineHeight / 2 + bodyLineHeight / 2;
    for (let i = 0; i < bodyLines.length; i += 1) {
      ctx.fillText(bodyLines[i], 0, bodyStartY + i * bodyLineHeight);
    }
    ctx.restore();

    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    // WHY: Mipmaps + transparent edges can bleed and create large faint quads.
    // Labels are close-range dev signage, so disable mipmaps for clean blending.
    texture.generateMipmaps = false;
    texture.minFilter = THREE.LinearFilter;
    texture.magFilter = THREE.LinearFilter;
    texture.anisotropy = this.maxAnisotropy;
    // NOTE: Keep straight alpha; this is more consistent across WebGL/WebGPU for SpriteMaterial.
    texture.premultiplyAlpha = false;
    texture.needsUpdate = true;
    ProceduralBuilder.sectionLabelTextureTemplates.set(textureCacheKey, texture);
    const material = new THREE.SpriteMaterial({
      map: texture,
      depthTest: true,
      depthWrite: false,
      transparent: true,
      opacity: 1,
    });
    material.premultipliedAlpha = false;
    // NOTE: Avoid CustomBlending for broad WebGPU compatibility.
    material.blending = THREE.NormalBlending;
    const sprite = new THREE.Sprite(material);
    sprite.position.copy(position);
    sprite.scale.set(scaleX * 0.92, scaleY * 0.9, 1);
    sprite.name = `Label_${text.slice(0, 18)}`;
    sprite.renderOrder = 20;
    this.scene.add(sprite);
    this.meshes.push(sprite);
  }

  private createMaterialsBay(base: THREE.Vector3, bayWidth: number, _fallbackMaterial: THREE.Material): void {
    const frontZ = base.z + 3;
    const backZ = base.z - 2;
    const xSpan = Math.max(8, bayWidth - 12);
    const spacing = xSpan / 5;
    const startX = -xSpan / 2 + spacing * 0.5;

    // --- Materials ---
    const glass = new THREE.MeshPhysicalMaterial({
      color: 0xbfe9ff,
      roughness: 0.05,
      metalness: 0,
      transmission: 1,
      thickness: 0.35,
      ior: 1.45,
    });
    const mirror = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.02, metalness: 1 });
    const copper = new THREE.MeshStandardMaterial({ color: 0xb87333, roughness: 0.35, metalness: 1 });
    const ceramic = new THREE.MeshPhysicalMaterial({
      color: 0xf5f0e8,
      roughness: 0.25,
      metalness: 0,
      clearcoat: 1.0,
      clearcoatRoughness: 0.08,
    });
    const emissiveGreen = new THREE.MeshStandardMaterial({
      color: 0x222222,
      roughness: 0.55,
      metalness: 0.05,
      emissive: 0x44ff99,
      emissiveIntensity: 1.8,
    });
    this.animatedMaterialsArr.push({ mat: emissiveGreen, baseIntensity: 1.8, speed: 2.2 });

    const rough = new THREE.MeshStandardMaterial({ color: 0xb4b4b4, roughness: 0.95, metalness: 0 });
    const metallic = new THREE.MeshStandardMaterial({ color: 0x9aa7b0, roughness: 0.18, metalness: 1 });
    const brushed = new THREE.MeshStandardMaterial({ color: 0x888888, roughness: 0.72, metalness: 0.9 });
    const iridescent = new THREE.MeshPhysicalMaterial({
      color: 0xccccdd,
      roughness: 0.15,
      metalness: 0.1,
      iridescence: 1.0,
      iridescenceIOR: 1.3,
    });
    const lava = new THREE.MeshStandardMaterial({
      color: 0x331100,
      roughness: 0.6,
      metalness: 0.1,
      emissive: 0xff4400,
      emissiveIntensity: 2.5,
    });
    this.animatedMaterialsArr.push({ mat: lava, baseIntensity: 2.5, speed: 1.6 });

    // Front row (z = frontZ): Glass, Mirror, Copper, Ceramic, Emissive
    const frontRow: Array<{ name: string; mat: THREE.Material; shape: "sphere" | "box" }> = [
      { name: "Glass", mat: glass, shape: "box" },
      { name: "Mirror", mat: mirror, shape: "box" },
      { name: "Copper", mat: copper, shape: "sphere" },
      { name: "Ceramic", mat: ceramic, shape: "sphere" },
      { name: "Emissive", mat: emissiveGreen, shape: "sphere" },
    ];
    // Back row (z = backZ): Rough, Metal, Brushed, Iridescent, Lava
    const backRow: Array<{ name: string; mat: THREE.Material; shape: "sphere" | "box" }> = [
      { name: "Rough", mat: rough, shape: "sphere" },
      { name: "Metal", mat: metallic, shape: "sphere" },
      { name: "Brushed", mat: brushed, shape: "box" },
      { name: "Iridescent", mat: iridescent, shape: "sphere" },
      { name: "Lava", mat: lava, shape: "sphere" },
    ];

    const placeRow = (samples: typeof frontRow, rowZ: number) => {
      samples.forEach((s, i) => {
        const x = startX + i * spacing;
        const y = base.y + 1.05;
        const geom =
          s.shape === "sphere" ? new THREE.SphereGeometry(0.8, 22, 18) : new THREE.BoxGeometry(1.6, 1.6, 1.6);
        const mesh = new THREE.Mesh(geom, s.mat);
        mesh.position.set(x, y, rowZ);
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        mesh.name = `MatSample_${s.name}`;
        this.scene.add(mesh);
        this.meshes.push(mesh);
        mesh.updateWorldMatrix(true, false);
        this.colliders.push(this.colliderFactory.createTrimesh(mesh));
      });
    };
    placeRow(frontRow, frontZ);
    placeRow(backRow, backZ);

    // Backplate removed — open-air design, no walls.
  }

  /** New VFX showcase with 4 demos: dissolve, fire+smoke, lightning+rain, glowing ring. */
  private async createVfxBayV2(base: THREE.Vector3, bayWidth: number): Promise<void> {
    if (!this.supportsAdvancedGpuEffects) {
      this.createVfxBayFallback(base, bayWidth);
      return;
    }
    const gen = this.loadGenerationRef.value;
    try {
      const { createVfxShowcase } = await import("@level/VfxShowcase");
      if (this.loadGenerationRef.value !== gen) return;
      const result = await createVfxShowcase(this.scene, base, bayWidth);
      if (this.loadGenerationRef.value !== gen) {
        result.dispose();
        return;
      }
      this.meshes.push(...result.objects);
      this.vfxDisposeCallbacks.push(result.dispose);
      this.vfxUpdateCallbacks.push(result.update);
    } catch (err) {
      console.warn("[ProceduralBuilder] VFX showcase failed, using the sprite fallback:", err);
      if (this.loadGenerationRef.value === gen) this.createVfxBayFallback(base, bayWidth);
    }
  }

  /** Legacy sprite-based VFX bay (WebGL fallback). */
  private createVfxBayFallback(base: THREE.Vector3, bayWidth: number): void {
    const halfW = bayWidth * 0.5;
    const tornadoX = -Math.min(16, halfW * 0.6);
    const fireX = Math.min(10, halfW * 0.37);
    const laserX = Math.min(16, halfW * 0.6);
    const lightningX = 0;
    const scannerX = -Math.min(8, halfW * 0.3);
    const backRowZ = base.z - 3;
    const frontRowZ = base.z + 3;

    const additiveCyan = new THREE.MeshBasicMaterial({
      color: 0x66f2ff,
      transparent: true,
      opacity: 0.72,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const additiveOrange = new THREE.MeshBasicMaterial({
      color: 0xff8a3d,
      transparent: true,
      opacity: 0.74,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const additiveRed = new THREE.MeshBasicMaterial({
      color: 0xff5a52,
      transparent: true,
      opacity: 0.78,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });

    const tornadoGroup = new THREE.Group();
    tornadoGroup.name = "VFX_Tornado";
    tornadoGroup.position.set(tornadoX, base.y + 0.1, backRowZ);

    const tornadoInner = new THREE.Mesh(new THREE.CylinderGeometry(1.2, 0.45, 5.8, 20, 1, true), additiveOrange);
    tornadoInner.name = "VFX_TornadoInner";
    tornadoInner.position.y = 2.9;
    tornadoInner.scale.x = 1.05;
    tornadoInner.scale.z = 1.18;
    tornadoInner.castShadow = false;
    tornadoInner.receiveShadow = false;
    tornadoGroup.add(tornadoInner);

    const tornadoOuter = new THREE.Mesh(
      new THREE.CylinderGeometry(1.55, 0.72, 6.4, 20, 1, true),
      new THREE.MeshBasicMaterial({
        color: 0x1b0d07,
        transparent: true,
        opacity: 0.38,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    tornadoOuter.name = "VFX_TornadoOuter";
    tornadoOuter.position.y = 3.1;
    tornadoOuter.castShadow = false;
    tornadoOuter.receiveShadow = false;
    tornadoGroup.add(tornadoOuter);

    const tornadoFloor = new THREE.Mesh(
      new THREE.RingGeometry(1.8, 3.1, 32),
      new THREE.MeshBasicMaterial({
        color: 0xff934d,
        transparent: true,
        opacity: 0.55,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    tornadoFloor.name = "VFX_TornadoFloor";
    tornadoFloor.rotation.x = -Math.PI / 2;
    tornadoFloor.position.y = 0.02;
    tornadoGroup.add(tornadoFloor);

    this.scene.add(tornadoGroup);
    this.meshes.push(tornadoGroup);

    const tornadoLight = new THREE.PointLight(0xff6b2d, 12, 16, 2);
    tornadoLight.position.set(tornadoX, base.y + 3.0, backRowZ);
    tornadoLight.castShadow = false;
    tornadoLight.name = "VFX_TornadoLight";
    this.scene.add(tornadoLight);
    this.meshes.push(tornadoLight);

    // Ground glow plane under fire.
    const glowMat = new THREE.MeshStandardMaterial({
      color: 0x110000,
      emissive: 0xff4400,
      emissiveIntensity: 1.2,
      roughness: 0.9,
      transparent: true,
      opacity: 0.6,
    });
    const glowPlane = new THREE.Mesh(new THREE.PlaneGeometry(5, 4), glowMat);
    glowPlane.rotation.x = -Math.PI / 2;
    glowPlane.position.set(fireX, base.y + 0.02, frontRowZ);
    glowPlane.name = "VFX_FireGlow";
    glowPlane.receiveShadow = false;
    glowPlane.castShadow = false;
    this.scene.add(glowPlane);
    this.meshes.push(glowPlane);

    const fireCore = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.22, 3.5, 14, 1, true), additiveOrange.clone());
    fireCore.position.set(fireX, base.y + 1.75, frontRowZ);
    fireCore.name = "VFX_FireInner";
    fireCore.castShadow = false;
    fireCore.receiveShadow = false;
    this.scene.add(fireCore);
    this.meshes.push(fireCore);

    const fireShell = new THREE.Mesh(
      new THREE.CylinderGeometry(0.72, 0.34, 4.1, 14, 1, true),
      new THREE.MeshBasicMaterial({
        color: 0x4e1d06,
        transparent: true,
        opacity: 0.42,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    fireShell.position.set(fireX, base.y + 2.05, frontRowZ);
    fireShell.name = "VFX_FireOuter";
    fireShell.castShadow = false;
    fireShell.receiveShadow = false;
    this.scene.add(fireShell);
    this.meshes.push(fireShell);

    // Fire point light.
    const fireLight = new THREE.PointLight(0xff6622, 15, 14, 2);
    fireLight.position.set(fireX, base.y + 2.0, frontRowZ);
    fireLight.castShadow = false;
    fireLight.name = "VFX_FireLight";
    this.scene.add(fireLight);
    this.meshes.push(fireLight);

    // Laser bar (emissive).
    const laserMat = new THREE.MeshStandardMaterial({
      color: 0x220000,
      roughness: 0.2,
      metalness: 0.2,
      emissive: 0xff2a2a,
      emissiveIntensity: 2.6,
    });
    const laserGlowMat = additiveRed.clone();
    laserGlowMat.opacity = 0.34;
    const laserA = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 10, 10), laserMat);
    laserA.position.set(laserX, base.y + 1.8, backRowZ);
    laserA.rotation.z = Math.PI * 0.35;
    laserA.castShadow = false;
    laserA.receiveShadow = false;
    laserA.name = "VFX_LaserA";
    this.scene.add(laserA);
    this.meshes.push(laserA);

    const laserB = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 10, 10), laserMat);
    laserB.position.set(laserX, base.y + 1.8, backRowZ);
    laserB.rotation.z = -Math.PI * 0.35;
    laserB.castShadow = false;
    laserB.receiveShadow = false;
    laserB.name = "VFX_LaserB";
    this.scene.add(laserB);
    this.meshes.push(laserB);

    const laserGlowA = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 10.2, 10), laserGlowMat);
    laserGlowA.position.copy(laserA.position);
    laserGlowA.rotation.copy(laserA.rotation);
    laserGlowA.castShadow = false;
    laserGlowA.receiveShadow = false;
    this.scene.add(laserGlowA);
    this.meshes.push(laserGlowA);

    const laserGlowB = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 10.2, 10), laserGlowMat);
    laserGlowB.position.copy(laserB.position);
    laserGlowB.rotation.copy(laserB.rotation);
    laserGlowB.castShadow = false;
    laserGlowB.receiveShadow = false;
    this.scene.add(laserGlowB);
    this.meshes.push(laserGlowB);

    const laserLight = new THREE.PointLight(0xff3a3a, 12, 14, 2);
    laserLight.position.set(laserX, base.y + 2.0, backRowZ);
    laserLight.castShadow = false;
    laserLight.name = "VFX_LaserLight";
    this.scene.add(laserLight);
    this.meshes.push(laserLight);

    const lightningRibbon = new THREE.Mesh(
      new THREE.PlaneGeometry(8, 0.38, 1, 1),
      new THREE.MeshBasicMaterial({
        color: 0xa6d8ff,
        transparent: true,
        opacity: 0.9,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    lightningRibbon.position.set(lightningX, base.y + 2.4, backRowZ);
    lightningRibbon.name = "VFX_Lightning";
    lightningRibbon.castShadow = false;
    lightningRibbon.receiveShadow = false;
    this.scene.add(lightningRibbon);
    this.meshes.push(lightningRibbon);

    const lightningRibbon2 = new THREE.Mesh(
      new THREE.PlaneGeometry(6.2, 0.26, 1, 1),
      new THREE.MeshBasicMaterial({
        color: 0xd6f2ff,
        transparent: true,
        opacity: 0.68,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    lightningRibbon2.position.set(lightningX, base.y + 1.8, backRowZ + 0.3);
    lightningRibbon2.name = "VFX_Lightning2";
    lightningRibbon2.castShadow = false;
    lightningRibbon2.receiveShadow = false;
    this.scene.add(lightningRibbon2);
    this.meshes.push(lightningRibbon2);

    // Lightning point light (static fallback).
    const lightningLight = new THREE.PointLight(0x88ccff, 10, 14, 2);
    lightningLight.position.set(lightningX, base.y + 2.5, backRowZ);
    lightningLight.castShadow = false;
    lightningLight.name = "VFX_LightningLight";
    this.scene.add(lightningLight);
    this.meshes.push(lightningLight);
    this.vfxLightningLightRef = lightningLight;

    // Scanner ring (static fallback).
    const scanner = new THREE.Group();
    scanner.name = "VFX_Scanner";
    scanner.position.set(scannerX, base.y, frontRowZ);

    const scanOuter = new THREE.Mesh(new THREE.RingGeometry(1.6, 1.85, 48), additiveCyan.clone());
    scanOuter.rotation.x = -Math.PI / 2;
    scanOuter.position.y = 0.5;
    scanOuter.name = "VFX_ScannerOuter";
    scanner.add(scanOuter);

    const scanInner = new THREE.Mesh(
      new THREE.RingGeometry(0.8, 1.0, 36),
      new THREE.MeshBasicMaterial({
        color: 0x90f8ff,
        transparent: true,
        opacity: 0.58,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    scanInner.rotation.x = -Math.PI / 2;
    scanInner.position.y = 0.5;
    scanInner.name = "VFX_ScannerInner";
    scanner.add(scanInner);

    const scanBeam = new THREE.Mesh(
      new THREE.PlaneGeometry(0.65, 5.2),
      new THREE.MeshBasicMaterial({
        color: 0x56f1ff,
        transparent: true,
        opacity: 0.28,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    scanBeam.position.y = 2.6;
    scanBeam.name = "VFX_ScanBeam";
    scanner.add(scanBeam);

    this.scene.add(scanner);
    this.meshes.push(scanner);

    const scannerLight = new THREE.PointLight(0x4ce7ff, 8, 12, 2);
    scannerLight.position.set(scannerX, base.y + 2.2, frontRowZ);
    scannerLight.castShadow = false;
    scannerLight.name = "VFX_ScannerLight";
    this.scene.add(scannerLight);
    this.meshes.push(scannerLight);

    const animateBillboard = (mesh: THREE.Object3D) => {
      this.vfxUpdateCallbacks.push(() => {
        mesh.lookAt(this.scene.position.x, mesh.getWorldPosition(new THREE.Vector3()).y, this.scene.position.z);
      });
    };

    animateBillboard(lightningRibbon);
    animateBillboard(lightningRibbon2);
    animateBillboard(scanBeam);

    this.vfxUpdateCallbacks.push((dt) => {
      const pulse = (Math.sin(performance.now() * 0.0032) + 1) * 0.5;
      tornadoGroup.rotation.y += dt * 0.35;
      fireCore.rotation.y += dt * 0.55;
      fireShell.rotation.y -= dt * 0.28;
      scanOuter.rotation.z += dt * 0.45;
      scanInner.rotation.z -= dt * 0.55;
      scanOuter.material.opacity = 0.55 + pulse * 0.18;
      scanBeam.material.opacity = 0.2 + pulse * 0.2;
      laserGlowA.material.opacity = 0.26 + pulse * 0.1;
      laserGlowB.material.opacity = 0.26 + pulse * 0.1;
      lightningRibbon.material.opacity = 0.72 + pulse * 0.18;
      lightningRibbon2.material.opacity = 0.5 + pulse * 0.16;
      fireLight.intensity = 12 + pulse * 4;
      lightningLight.intensity = 8 + pulse * 2.5;
      scannerLight.intensity = 6 + pulse * 2;
    });

    // Backdrop removed — open-air design.
  }

  private createCircleTexture(): THREE.CanvasTexture {
    const canvas = document.createElement("canvas");
    canvas.width = 64;
    canvas.height = 64;
    const ctx = canvas.getContext("2d");
    if (ctx) {
      ctx.beginPath();
      ctx.arc(32, 32, 28, 0, Math.PI * 2);
      ctx.fillStyle = "#ffffff";
      ctx.fill();
    }
    const tex = new THREE.CanvasTexture(canvas);
    tex.generateMipmaps = false;
    tex.minFilter = THREE.LinearFilter;
    tex.magFilter = THREE.LinearFilter;
    return tex;
  }

  /** Collect all created resources into a result object for LevelManager. */
  getResult(): ProceduralBuildResult {
    return {
      meshes: this.meshes,
      colliders: this.colliders,
      bodies: this.bodies,
      movingPlatforms: this.movingPlatformsArr,
      floatingPlatforms: this.floatingPlatformsArr,
      dynamicBodies: this.dynamicBodiesArr,
      ladderZones: this.ladderZonesArr,
      animatedMaterials: this.animatedMaterialsArr,
      dustMotes: this.dustMotesArr,
      sparkleParticles: (this as unknown as { _sparkles?: SparkleParticles })._sparkles ?? null,
      vfxLightningLight: this.vfxLightningLightRef,
      spawnPoint: this.spawnPointData,
      navMeshManager: this.navMeshManagerRef,
      navDebugOverlay: this.navDebugOverlayRef,
      vfxDisposeCallbacks: this.vfxDisposeCallbacks,
      vfxUpdateCallbacks: this.vfxUpdateCallbacks,
    };
  }
}
