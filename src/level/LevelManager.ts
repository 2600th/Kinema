import type { EventBus } from "@core/EventBus";
import type { Disposable, LadderZone, SpawnPointData } from "@core/types";
import type { GraphicsProfile, ShadowQualityTier } from "@core/UserSettings";
import RAPIER from "@dimforge/rapier3d";
import { isMarkerBrush } from "@editor/brushes/index";
import type { LevelDataV2, SerializedObjectV2 } from "@editor/LevelSerializer";
import type { ShowcaseStationKey } from "@level/ShowcaseLayout";
import type { NavDebugOverlay } from "@navigation/NavDebugOverlay";
import { NavMeshManager } from "@navigation/NavMeshManager";
import { ColliderFactory } from "@physics/ColliderFactory";
import type { PhysicsWorld } from "@physics/PhysicsWorld";
import * as THREE from "three";
import { clone as skeletonClone } from "three/addons/utils/SkeletonUtils.js";
import { AssetLoader } from "./AssetLoader";
import {
  createObjectPhysics,
  createSourceObject,
  isNonPhysicalSource,
  type ObjectPhysics,
  type ObjectPhysicsType,
} from "./customLevelObjects";
import { LevelValidator } from "./LevelValidator";
import { LightingSystem } from "./LightingSystem";
import { MeshParser } from "./MeshParser";
import {
  type AnimatedMaterialEntry,
  type DustMoteEntry,
  type DynamicBodyEntry,
  type FloatingPlatformEntry,
  type MovingPlatformEntry,
  ProceduralBuilder,
} from "./ProceduralBuilder";
import { setGrassProfile } from "./style/grass";

const _platformNextPos = new THREE.Vector3();
const _platformEuler = new THREE.Euler();
const _platformQuat = new THREE.Quaternion();
const _platformRV3 = new RAPIER.Vector3(0, 0, 0);
const _platformRQuat = new RAPIER.Quaternion(0, 0, 0, 1);
const _floatOrigin = new RAPIER.Vector3(0, 0, 0);
const _floatDown = new RAPIER.Vector3(0, -1, 0);
const _floatImpulse = new RAPIER.Vector3(0, 0, 0);
const _floatLinvel = new RAPIER.Vector3(0, 0, 0);
const DEFAULT_SPAWN_Y = 2;

/** Dispose all texture slots on a PBR material. */
function disposeAllTextures(material: THREE.Material): void {
  const mat = material as THREE.MeshStandardMaterial;
  mat.map?.dispose();
  mat.normalMap?.dispose();
  mat.roughnessMap?.dispose();
  mat.metalnessMap?.dispose();
  mat.aoMap?.dispose();
  mat.emissiveMap?.dispose();
  mat.displacementMap?.dispose();
  mat.alphaMap?.dispose();
  mat.envMap?.dispose();
  mat.lightMap?.dispose();
  mat.bumpMap?.dispose();

  // MeshPhysicalMaterial additional texture slots
  const phys = material as THREE.MeshPhysicalMaterial;
  phys.clearcoatMap?.dispose();
  phys.clearcoatNormalMap?.dispose();
  phys.clearcoatRoughnessMap?.dispose();
  phys.transmissionMap?.dispose();
  phys.thicknessMap?.dispose();
  phys.sheenColorMap?.dispose();
  phys.sheenRoughnessMap?.dispose();
  phys.specularIntensityMap?.dispose();
  phys.specularColorMap?.dispose();
  phys.iridescenceMap?.dispose();
  phys.iridescenceThicknessMap?.dispose();
  phys.anisotropyMap?.dispose();
}

/** A Spawn piece stands on the ground; the hero appears this far above it and drops in. */
const SPAWN_MARKER_DROP = 0.9;

function createDefaultSpawnPoint(): SpawnPointData {
  return { position: new THREE.Vector3(0, DEFAULT_SPAWN_Y, 0) };
}

/** What the level editor needs to know about an object beyond its transform and source. */
export interface EditorEntryData {
  locked: boolean;
  visible: boolean;
  spawnTag?: string;
  brushParams?: Record<string, number>;
  physicsType: ObjectPhysicsType;
}

/** A gameplay marker placed in the level editor, in world space. */
export interface LevelMarker {
  id: string;
  position: THREE.Vector3;
  rotationY: number;
  scale: THREE.Vector3;
}

/** What a gameplay system needs to find the markers of its piece ("coin", "spikes", ...). */
export interface LevelMarkerSource {
  getMarkers(brushId: string): LevelMarker[];
}

/**
 * Manages level loading, scene traversal, collider creation, and cleanup.
 */
export class LevelManager implements Disposable {
  private assetLoader = new AssetLoader();
  private meshParser = new MeshParser();
  private levelValidator = new LevelValidator();
  private colliderFactory: ColliderFactory;

  private currentLevelName: string | null = null;
  private levelObjects: THREE.Object3D[] = [];
  private vfxDisposeCallbacks: Array<() => void> = [];
  private vfxUpdateCallbacks: Array<(dt: number) => void> = [];
  private levelColliders: RAPIER.Collider[] = [];
  private levelBodies: RAPIER.RigidBody[] = [];
  /** Per-object imported GLB asset paths loaded during JSON import. */
  private importedAssetPaths = new Set<string>();
  private spawnPoint: SpawnPointData = createDefaultSpawnPoint();
  private movingPlatforms: MovingPlatformEntry[] = [];
  private floatingPlatforms: FloatingPlatformEntry[] = [];
  private dynamicBodies: DynamicBodyEntry[] = [];
  /** True while the loaded level came from level-editor data. */
  private customLevel = false;
  private customLevelCreated: string | null = null;
  /** Body and collider of each custom-level object, so the editor edits the ones the level owns. */
  private objectPhysics = new Map<THREE.Object3D, ObjectPhysics>();
  /** Where each custom dynamic body starts, to put it back when a play-test ends. */
  private dynamicHomes = new Map<RAPIER.RigidBody, { position: THREE.Vector3; rotation: THREE.Quaternion }>();
  private ladderZones: LadderZone[] = [];
  private simTime = 0;
  private animatedMaterials: AnimatedMaterialEntry[] = [];
  private vfxLightningLight: THREE.PointLight | null = null;
  private dustMotes: DustMoteEntry[] = [];
  private sparkleParticles: { update(dt: number): void; dispose(): void } | null = null;
  private lighting: LightingSystem;
  private navMeshManager: NavMeshManager | null = null;
  private navDebugOverlay: NavDebugOverlay | null = null;
  private textureAnisotropy = 8;
  private _loadGeneration = { value: 0 };

  constructor(
    private scene: THREE.Scene,
    private physicsWorld: PhysicsWorld,
    private eventBus: EventBus,
    maxAnisotropy?: number,
    private supportsAdvancedGpuEffects = true,
  ) {
    this.colliderFactory = new ColliderFactory(physicsWorld);
    this.lighting = new LightingSystem(scene);
    if (typeof maxAnisotropy === "number" && Number.isFinite(maxAnisotropy) && maxAnisotropy > 0) {
      this.textureAnisotropy = Math.max(1, Math.floor(maxAnisotropy));
    }
  }

  /** Get the current spawn point. */
  getSpawnPoint(): SpawnPointData {
    return this.spawnPoint;
  }

  /** Ladder trigger volumes for climb assist. */
  getLadderZones(): readonly LadderZone[] {
    return this.ladderZones;
  }

  /** Dynamic rigid bodies created by the level (for grab interactions). */
  getDynamicBodies(): ReadonlyArray<{ mesh: THREE.Object3D; body: RAPIER.RigidBody }> {
    // Expose only mesh/body; internal pose buffers are an implementation detail.
    return this.dynamicBodies;
  }

  /** Read-only list of level visuals for editor selection. */
  getLevelObjects(): ReadonlyArray<THREE.Object3D> {
    return this.levelObjects;
  }

  /**
   * Stop tracking an object's visual (the editor deleted it). Its body and collider stay owned
   * by the level, disabled, so an undo can bring the object back and unload still frees them.
   */
  removeLevelObject(mesh: THREE.Object3D): void {
    this.levelObjects = this.levelObjects.filter((o) => o !== mesh);
    this.dynamicBodies = this.dynamicBodies.filter((d) => d.mesh !== mesh);
  }

  /* ---- Custom levels (made in the level editor) ---- */

  /** True when the current level came from level-editor data, so the editor can open on it. */
  isCustomLevel(): boolean {
    return this.customLevel;
  }

  /** Name and creation stamp of the custom level, which together identify a saved level. */
  getLevelMeta(): { name: string; created: string | null } {
    return { name: this.currentLevelName ?? "", created: this.customLevelCreated };
  }

  /** The editor saved the level, possibly under a new name. */
  setLevelMeta(meta: { name: string; created: string }): void {
    if (!this.customLevel) return;
    this.currentLevelName = meta.name;
    this.customLevelCreated = meta.created;
  }

  /** Create one saved object, add it to the scene (under `parent` when given) and own it. */
  async spawnEntry(entry: SerializedObjectV2, parent?: THREE.Object3D): Promise<THREE.Object3D | null> {
    const obj = await this.createEntryObject(entry);
    if (!obj) return null;
    (parent ?? this.scene).add(obj);
    this.adoptEntryObject(obj, entry);
    return obj;
  }

  /** Track an object the editor removed and then restored (undo of a delete). */
  addLevelObject(obj: THREE.Object3D): void {
    if (!this.levelObjects.includes(obj)) this.levelObjects.push(obj);
    const physics = this.objectPhysics.get(obj);
    if (physics?.body.isDynamic()) this.trackDynamicBody(obj, physics.body);
  }

  getObjectPhysics(obj: THREE.Object3D): ObjectPhysics | undefined {
    return this.objectPhysics.get(obj);
  }

  /**
   * Give an object a new body and collider built from its current pose and scale (the editor
   * scaled it or changed its physics type), freeing the ones it had.
   */
  rebuildObjectPhysics(obj: THREE.Object3D, type: ObjectPhysicsType): ObjectPhysics | null {
    const previous = this.objectPhysics.get(obj);
    if (previous) {
      this.levelBodies = this.levelBodies.filter((body) => body !== previous.body);
      this.levelColliders = this.levelColliders.filter((collider) => collider !== previous.collider);
      this.dynamicBodies = this.dynamicBodies.filter((entry) => entry.body !== previous.body);
      this.dynamicHomes.delete(previous.body);
      this.physicsWorld.removeBody(previous.body);
      this.objectPhysics.delete(obj);
    }
    const source = (obj.userData as { editorSource?: SerializedObjectV2["source"] }).editorSource;
    if (!source) return null;
    const physics = createObjectPhysics(this.physicsWorld.world, obj, source, type);
    if (physics) this.trackObjectPhysics(obj, physics, type);
    return physics;
  }

  /** World-space markers of one gameplay brush ("coin", "checkpoint", ...), in level order. */
  getMarkers(brushId: string): LevelMarker[] {
    const markers: LevelMarker[] = [];
    const euler = new THREE.Euler();
    for (const obj of this.levelObjects) {
      const source = (obj.userData as { editorSource?: SerializedObjectV2["source"] }).editorSource;
      if (source?.type !== "brush" || source.brush !== brushId) continue;
      obj.updateWorldMatrix(true, false);
      euler.setFromQuaternion(obj.getWorldQuaternion(new THREE.Quaternion()), "YXZ");
      markers.push({
        id: obj.uuid,
        position: obj.getWorldPosition(new THREE.Vector3()),
        rotationY: euler.y,
        scale: obj.getWorldScale(new THREE.Vector3()),
      });
    }
    return markers;
  }

  /**
   * Navmesh over a custom level's solid, static pieces, so creatures placed in the editor
   * have ground to walk on. Rebuilt each time play starts, since the level may have changed.
   */
  buildCustomNavMesh(): NavMeshManager | null {
    if (!this.customLevel) return this.navMeshManager;
    this.navMeshManager?.dispose(this.scene);
    this.navMeshManager = null;
    this.scene.updateMatrixWorld(true);
    const meshes = new Set<THREE.Mesh>();
    for (const [obj, physics] of this.objectPhysics) {
      if (!physics.body.isFixed() || !obj.visible) continue;
      obj.traverse((child) => {
        if (child instanceof THREE.Mesh && child.geometry?.getAttribute("position")) meshes.add(child);
      });
    }
    if (meshes.size === 0) return null;
    const manager = new NavMeshManager();
    manager.generate([...meshes]);
    this.navMeshManager = manager;
    return manager;
  }

  /** Markers show in the editor and hide while playing, when the game spawns the real objects. */
  setMarkersVisible(visible: boolean): void {
    for (const obj of this.levelObjects) {
      const data = obj.userData as { editorSource?: SerializedObjectV2["source"]; editorEntry?: EditorEntryData };
      if (data.editorSource?.type !== "brush" || !isMarkerBrush(data.editorSource.brush)) continue;
      obj.visible = visible && (data.editorEntry?.visible ?? true);
    }
  }

  /** Take the player spawn from the first player Spawn marker, as the saved file would. */
  refreshSpawnPointFromMarkers(): void {
    if (!this.customLevel) return;
    const spawn =
      this.levelObjects.find((obj) => {
        const data = obj.userData as { editorSource?: SerializedObjectV2["source"]; editorEntry?: EditorEntryData };
        return data.editorSource?.brush === "spawn" && (data.editorEntry?.spawnTag ?? "player") === "player";
      }) ?? null;
    if (!spawn) {
      this.spawnPoint = createDefaultSpawnPoint();
      return;
    }
    spawn.updateWorldMatrix(true, false);
    this.spawnPoint = {
      position: spawn.getWorldPosition(new THREE.Vector3()).add(new THREE.Vector3(0, SPAWN_MARKER_DROP, 0)),
      rotation: new THREE.Euler().setFromQuaternion(spawn.getWorldQuaternion(new THREE.Quaternion())),
    };
  }

  /** Remember where every custom dynamic body is now: the pose a play-test returns to. */
  captureDynamicHomes(): void {
    for (const [obj, physics] of this.objectPhysics) {
      if (!physics.body.isDynamic()) continue;
      obj.updateWorldMatrix(true, false);
      this.dynamicHomes.set(physics.body, {
        position: obj.getWorldPosition(new THREE.Vector3()),
        rotation: obj.getWorldQuaternion(new THREE.Quaternion()),
      });
    }
  }

  /** Put every custom dynamic body, and its visual, back where it started. */
  resetDynamicBodies(): void {
    for (const entry of this.dynamicBodies) {
      const home = this.dynamicHomes.get(entry.body);
      if (!home) continue;
      entry.body.setTranslation(home.position, true);
      entry.body.setRotation(home.rotation, true);
      entry.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
      entry.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
      entry.hasPose = false;
      const parent = entry.mesh.parent;
      entry.mesh.position.copy(home.position);
      entry.mesh.quaternion.copy(home.rotation);
      if (parent && parent !== this.scene) {
        parent.updateWorldMatrix(true, false);
        parent.worldToLocal(entry.mesh.position);
        entry.mesh.quaternion.premultiply(parent.getWorldQuaternion(new THREE.Quaternion()).invert());
      }
    }
  }

  /** Navigation patrol system (for game loop wiring). */

  /** Navigation debug overlay (for toggling navmesh visualization). */
  getNavMeshManager(): NavMeshManager | null {
    return this.navMeshManager;
  }

  getNavDebugOverlay(): NavDebugOverlay | null {
    return this.navDebugOverlay;
  }

  /** Allows runtime quality changes to update shadow map budgets. */
  setGraphicsProfile(profile: GraphicsProfile): void {
    this.lighting.setGraphicsProfile(profile);
    setGrassProfile(profile);
  }

  setShadowQualityTier(tier: ShadowQualityTier): void {
    this.lighting.setShadowQualityTier(tier);
  }

  getShadowQualityTier(): ShadowQualityTier {
    return this.lighting.getShadowQualityTier();
  }

  setLightDebugEnabled(enabled: boolean): void {
    this.lighting.setLightDebugEnabled(enabled);
  }

  getLightDebugEnabled(): boolean {
    return this.lighting.getLightDebugEnabled();
  }

  setShadowDebugEnabled(enabled: boolean): void {
    this.lighting.setShadowDebugEnabled(enabled);
  }

  getShadowDebugEnabled(): boolean {
    return this.lighting.getShadowDebugEnabled();
  }

  setShadowsEnabled(enabled: boolean): void {
    this.lighting.setShadowsEnabled(enabled);
  }

  /** Load a level by name. 'procedural' generates a test level. */
  async load(name: string): Promise<void> {
    // Unload current level first
    if (this.currentLevelName) {
      this.unload();
    }
    // Always reset before each load so levels without spawnpoints are deterministic.
    this.spawnPoint = createDefaultSpawnPoint();

    if (name === "procedural") {
      await this.buildProcedural(null);
    } else {
      this.eventBus.emit("loading:progress", { progress: 0.1 });
      await this.loadGLTF(name);
      this.eventBus.emit("loading:progress", { progress: 0.8 });
    }

    this.currentLevelName = name;
    this.addLighting();
    this.eventBus.emit("loading:progress", { progress: 1.0 });
    this.eventBus.emit("level:loaded", { name });
    console.log(`[LevelManager] Level "${name}" loaded`);
  }

  /** Load a single showcase station in isolation for debugging. */
  async loadStation(key: ShowcaseStationKey): Promise<void> {
    if (this.currentLevelName) {
      this.unload();
    }
    this.spawnPoint = createDefaultSpawnPoint();
    this.eventBus.emit("loading:progress", { progress: 0.1 });
    await this.buildProcedural(key);
    this.currentLevelName = `station:${key}`;
    this.addLighting();
    this.eventBus.emit("loading:progress", { progress: 1.0 });
    this.eventBus.emit("level:loaded", { name: `station:${key}` });
    console.log(`[LevelManager] Station "${key}" loaded`);
  }

  /** Public accessor for the asset loader (used by editor for GLB import). */
  getAssetLoader(): AssetLoader {
    return this.assetLoader;
  }

  /**
   * Load a level from editor JSON (LevelDataV2).
   * Spawns all objects, creates physics, adds lighting.
   */
  async loadFromJSON(data: LevelDataV2): Promise<void> {
    if (this.currentLevelName) {
      this.unload();
    }
    this.spawnPoint = createDefaultSpawnPoint();
    this.eventBus.emit("loading:progress", { progress: 0.1 });

    // Apply spawn point from JSON — prefer tagged spawnPoints array, fall back to legacy
    const playerSpawn = data.spawnPoints?.find((s) => s.tag === "player") ?? data.spawnPoints?.[0];
    if (playerSpawn) {
      const [x, y, z] = playerSpawn.position;
      this.spawnPoint = {
        position: new THREE.Vector3(x, y + SPAWN_MARKER_DROP, z),
        ...(playerSpawn.rotation && {
          rotation: new THREE.Euler(playerSpawn.rotation[0], playerSpawn.rotation[1], playerSpawn.rotation[2]),
        }),
      };
    } else if (data.spawnPoint?.position) {
      const [x, y, z] = data.spawnPoint.position;
      this.spawnPoint = { position: new THREE.Vector3(x, y, z) };
    }

    this.customLevel = true;
    this.customLevelCreated = data.created ?? null;
    const spawnedObjects = new Map<string, THREE.Object3D>();

    // Create each object first so hierarchy can be reconstructed before physics is built.
    for (const entry of data.objects) {
      const obj = await this.createEntryObject(entry);
      if (obj) spawnedObjects.set(entry.id, obj);
    }

    // Rebuild the authored hierarchy using serialized local transforms.
    for (const entry of data.objects) {
      const obj = spawnedObjects.get(entry.id);
      if (!obj) continue;
      const parent = entry.parentId ? (spawnedObjects.get(entry.parentId) ?? null) : null;
      (parent ?? this.scene).add(obj);
    }

    // Track objects and build physics once world transforms are correct.
    for (const entry of data.objects) {
      const obj = spawnedObjects.get(entry.id);
      if (obj) this.adoptEntryObject(obj, entry);
    }
    this.setMarkersVisible(false);

    this.eventBus.emit("loading:progress", { progress: 0.5 });

    this.currentLevelName = data.name || "custom";
    this.addLighting();
    this.eventBus.emit("loading:progress", { progress: 0.8 });
    this.eventBus.emit("loading:progress", { progress: 1.0 });
    this.eventBus.emit("level:loaded", { name: this.currentLevelName });
    console.log(`[LevelManager] JSON level "${this.currentLevelName}" loaded (${data.objects.length} objects)`);
  }

  /** Build the scene object for one saved entry: transform, material and editor tags applied. */
  private async createEntryObject(entry: SerializedObjectV2): Promise<THREE.Object3D | null> {
    const obj =
      entry.source.type === "glb" && entry.source.asset
        ? await this.loadGLBObject(entry.source.asset)
        : createSourceObject(entry.source);
    if (!obj) return null;

    const [px, py, pz] = entry.transform.position;
    const [rx, ry, rz] = entry.transform.rotation;
    const [sx, sy, sz] = entry.transform.scale;
    obj.position.set(px, py, pz);
    obj.rotation.set(rx, ry, rz);
    obj.scale.set(sx, sy, sz);

    // Apply material properties to all standard materials in the hierarchy
    const material = entry.material;
    if (material) {
      obj.traverse((child) => {
        if (child instanceof THREE.Mesh && child.material instanceof THREE.MeshStandardMaterial) {
          const mat = child.material;
          mat.color.set(material.color);
          mat.roughness = material.roughness;
          mat.metalness = material.metalness;
          mat.emissive.set(material.emissive);
          mat.emissiveIntensity = material.emissiveIntensity;
          if (material.opacity < 1) {
            mat.transparent = true;
            mat.opacity = material.opacity;
          }
        }
      });
    }

    obj.traverse((child) => {
      if (child instanceof THREE.Mesh) {
        child.castShadow = true;
        child.receiveShadow = true;
      }
    });
    obj.name = entry.name;
    obj.visible = entry.visible ?? true;
    obj.userData.editorSource = entry.source;
    obj.userData.editorEntry = {
      locked: entry.locked ?? false,
      visible: entry.visible ?? true,
      spawnTag: entry.spawnTag,
      brushParams: entry.brushParams,
      physicsType: entry.physics?.type ?? "static",
    } satisfies EditorEntryData;
    return obj;
  }

  /** Own an entry object that is already in the scene: track it and build its physics. */
  private adoptEntryObject(obj: THREE.Object3D, entry: SerializedObjectV2): void {
    this.levelObjects.push(obj);
    if (isNonPhysicalSource(entry.source)) return;
    const type = entry.physics?.type ?? "static";
    const physics = createObjectPhysics(this.physicsWorld.world, obj, entry.source, type);
    if (physics) this.trackObjectPhysics(obj, physics, type);
  }

  private trackObjectPhysics(obj: THREE.Object3D, physics: ObjectPhysics, type: ObjectPhysicsType): void {
    this.objectPhysics.set(obj, physics);
    this.levelBodies.push(physics.body);
    this.levelColliders.push(physics.collider);
    if (type === "dynamic") {
      this.trackDynamicBody(obj, physics.body);
      const position = physics.body.translation();
      const rotation = physics.body.rotation();
      this.dynamicHomes.set(physics.body, {
        position: new THREE.Vector3(position.x, position.y, position.z),
        rotation: new THREE.Quaternion(rotation.x, rotation.y, rotation.z, rotation.w),
      });
    }
  }

  /** Dynamic bodies drive their visual each frame (interpolated between physics steps). */
  private trackDynamicBody(obj: THREE.Object3D, body: RAPIER.RigidBody): void {
    if (this.dynamicBodies.some((entry) => entry.body === body)) return;
    const position = obj.getWorldPosition(new THREE.Vector3());
    const rotation = obj.getWorldQuaternion(new THREE.Quaternion());
    this.dynamicBodies.push({
      mesh: obj,
      body,
      prevPos: position.clone(),
      currPos: position.clone(),
      prevQuat: rotation.clone(),
      currQuat: rotation.clone(),
      hasPose: false,
    });
  }

  private async loadGLBObject(assetPath: string): Promise<THREE.Object3D | null> {
    try {
      this.importedAssetPaths.add(assetPath);
      const gltf = await this.assetLoader.load(assetPath);
      // Clone the entire scene so multi-mesh GLBs keep all children.
      // Deep-clone geometry and material per-mesh so disposal during unload
      // doesn't invalidate the cached GLTF for future reloads.
      const clone = skeletonClone(gltf.scene);
      clone.traverse((child) => {
        if (child instanceof THREE.Mesh) {
          child.geometry = child.geometry.clone();
          child.material = Array.isArray(child.material)
            ? child.material.map((m: THREE.Material) => m.clone())
            : child.material.clone();
        }
      });
      return clone;
    } catch (err) {
      console.warn(`[LevelManager] Failed to load GLB "${assetPath}", using placeholder`, err);
      const geo = new THREE.BoxGeometry(1, 1, 1);
      const mat = new THREE.MeshBasicMaterial({ color: 0xff00ff, wireframe: true });
      return new THREE.Mesh(geo, mat);
    }
  }

  /** Unload all current level resources. */
  unload(): void {
    this._loadGeneration.value++;
    const name = this.currentLevelName;

    // Evict GLTF cache to avoid reusing disposed geometries/materials
    if (name && name !== "procedural") {
      this.assetLoader.evict(`/assets/levels/${name}.glb`);
    }
    // Evict per-object imported GLB assets
    for (const assetPath of this.importedAssetPaths) {
      this.assetLoader.evict(assetPath);
    }
    this.importedAssetPaths.clear();

    // Remove physics
    for (const collider of this.levelColliders) {
      this.physicsWorld.removeCollider(collider);
    }
    for (const body of this.levelBodies) {
      this.physicsWorld.removeBody(body);
    }

    // Clear VFX interval timers
    for (const cb of this.vfxDisposeCallbacks) cb();
    this.vfxDisposeCallbacks = [];
    this.vfxUpdateCallbacks = [];

    // Remove scene objects starting from tracked roots so hierarchy children
    // are only disposed once.
    const trackedObjects = new Set(this.levelObjects);
    const rootObjects = this.levelObjects.filter((obj) => {
      const parent = obj.parent;
      return !(parent && trackedObjects.has(parent));
    });
    for (const obj of rootObjects) {
      this.scene.remove(obj);
      obj.traverse((child) => {
        if (child instanceof THREE.Mesh) {
          child.geometry.dispose();
          if (Array.isArray(child.material)) {
            child.material.forEach((m) => {
              disposeAllTextures(m);
              m.dispose();
            });
          } else {
            disposeAllTextures(child.material);
            child.material.dispose();
          }
        } else if (child instanceof THREE.Sprite) {
          const mat = child.material as THREE.SpriteMaterial;
          disposeAllTextures(mat);
          mat.dispose();
        }
      });
    }

    this.levelObjects = [];
    this.levelColliders = [];
    this.levelBodies = [];
    this.movingPlatforms = [];
    this.floatingPlatforms = [];
    this.dynamicBodies = [];
    this.customLevel = false;
    this.customLevelCreated = null;
    this.objectPhysics.clear();
    this.dynamicHomes.clear();
    this.ladderZones = [];
    this.simTime = 0;
    this.animatedMaterials = [];
    this.vfxLightningLight = null;
    this.dustMotes = [];
    this.sparkleParticles?.dispose();
    this.sparkleParticles = null;
    this.navDebugOverlay?.dispose();
    this.navDebugOverlay = null;
    this.navMeshManager?.dispose(this.scene);
    this.navMeshManager = null;
    this.lighting.clearLightReferences();
    this.currentLevelName = null;
    this.spawnPoint = createDefaultSpawnPoint();

    if (name) {
      this.eventBus.emit("level:unloaded", { name });
      console.log(`[LevelManager] Level "${name}" unloaded`);
    }
  }

  /** Update dynamic demo level elements (moving platforms). */
  fixedUpdate(dt: number): void {
    this.simTime += dt;

    for (const platform of this.movingPlatforms) {
      _platformNextPos.copy(platform.base);
      let nextRotY = platform.mesh.rotation.y;
      let nextRotX = platform.mesh.rotation.x;

      switch (platform.mode) {
        case "x":
          _platformNextPos.x = platform.base.x + Math.sin(this.simTime * platform.speed) * platform.amplitude;
          break;
        case "y":
          _platformNextPos.y = platform.base.y + Math.sin(this.simTime * platform.speed) * platform.amplitude;
          break;
        case "yRotate":
          _platformNextPos.y = platform.base.y + Math.sin(this.simTime * platform.speed) * platform.amplitude;
          nextRotY = this.simTime * platform.speed;
          break;
        case "xy":
          _platformNextPos.x = platform.base.x + Math.sin(this.simTime * platform.speed) * platform.amplitude;
          _platformNextPos.y = platform.base.y + Math.cos(this.simTime * platform.speed) * (platform.amplitude * 0.4);
          break;
        case "rotateY":
          nextRotY = this.simTime * platform.speed;
          break;
        case "rotateX":
          nextRotX = this.simTime * platform.speed;
          break;
      }

      platform.linearVelocity
        .copy(_platformNextPos)
        .sub(platform.lastPosition)
        .multiplyScalar(1 / Math.max(dt, 1e-5));
      platform.angularVelocity.set(
        (nextRotX - platform.lastRotX) / Math.max(dt, 1e-5),
        (nextRotY - platform.lastRotY) / Math.max(dt, 1e-5),
        0,
      );
      platform.lastPosition.copy(_platformNextPos);
      platform.lastRotX = nextRotX;
      platform.lastRotY = nextRotY;

      platform.mesh.position.copy(_platformNextPos);
      if (platform.mode === "rotateY" || platform.mode === "yRotate") {
        platform.mesh.rotation.set(
          platform.rotationOffset.x,
          nextRotY + platform.rotationOffset.y,
          platform.rotationOffset.z,
        );
      }
      if (platform.mode === "rotateX") {
        platform.mesh.rotation.set(
          nextRotX + platform.rotationOffset.x,
          platform.rotationOffset.y,
          platform.rotationOffset.z,
        );
      }

      _platformRV3.x = _platformNextPos.x;
      _platformRV3.y = _platformNextPos.y;
      _platformRV3.z = _platformNextPos.z;
      platform.body.setNextKinematicTranslation(_platformRV3);
      if (typeof platform.body.userData !== "object" || platform.body.userData === null) {
        platform.body.userData = {};
      }
      Object.assign(platform.body.userData as Record<string, unknown>, {
        kind: "moving-platform",
        platformLinearVelocity: {
          x: platform.linearVelocity.x,
          y: platform.linearVelocity.y,
          z: platform.linearVelocity.z,
        },
        platformAngularVelocity: {
          x: platform.angularVelocity.x,
          y: platform.angularVelocity.y,
          z: platform.angularVelocity.z,
        },
      });
      if (platform.mode === "rotateY" || platform.mode === "yRotate" || platform.mode === "rotateX") {
        _platformEuler.set(
          (platform.mode === "rotateX" ? nextRotX : 0) + platform.rotationOffset.x,
          (platform.mode === "rotateY" || platform.mode === "yRotate" ? nextRotY : 0) + platform.rotationOffset.y,
          platform.rotationOffset.z,
        );
        _platformQuat.setFromEuler(_platformEuler);
        _platformRQuat.x = _platformQuat.x;
        _platformRQuat.y = _platformQuat.y;
        _platformRQuat.z = _platformQuat.z;
        _platformRQuat.w = _platformQuat.w;
        platform.body.setNextKinematicRotation(_platformRQuat);
      }
    }

    // Floating dynamic platforms — ray from bottom of platform body.
    for (const platform of this.floatingPlatforms) {
      const p = platform.body.translation();
      // Cast from the body center so compressed platforms do not lose their
      // support sample when they dip close to the ground plane.
      _floatOrigin.x = p.x;
      _floatOrigin.y = p.y;
      _floatOrigin.z = p.z;
      const rayHit = this.physicsWorld.castRay(
        _floatOrigin,
        _floatDown,
        platform.rayLength,
        undefined,
        platform.body,
        (c) => !c.isSensor(),
      );
      if (rayHit?.collider.parent()) {
        const lv = platform.body.linvel();
        const floatingForce =
          platform.springK * (platform.floatingDistance - rayHit.timeOfImpact) - lv.y * platform.dampingC;
        const compression = Math.max(0, platform.floatingDistance - rayHit.timeOfImpact);
        const recoveryBoost = compression > 0.18 ? compression * platform.springK * 0.75 : 0;
        _floatImpulse.x = 0;
        _floatImpulse.y = floatingForce + recoveryBoost;
        _floatImpulse.z = 0;
        platform.body.applyImpulse(_floatImpulse, true);
      }

      if (
        platform.moveRangeMinX != null &&
        platform.moveRangeMaxX != null &&
        platform.moveSpeedX != null &&
        platform.moveDirectionX != null
      ) {
        if (p.x > platform.moveRangeMaxX) {
          platform.moveDirectionX = -1;
        } else if (p.x < platform.moveRangeMinX) {
          platform.moveDirectionX = 1;
        }
        const lv = platform.body.linvel();
        const targetVx = platform.moveDirectionX * platform.moveSpeedX;
        const accel = platform.moveAccelX ?? 6;
        const deltaVx = THREE.MathUtils.clamp(targetVx - lv.x, -accel * dt, accel * dt);
        _floatLinvel.x = lv.x + deltaVx;
        _floatLinvel.y = lv.y;
        _floatLinvel.z = lv.z * Math.max(0, 1 - dt * 8);
        platform.body.setLinvel(_floatLinvel, true);
      }
    }

    // Dynamic rigid body visuals are interpolated in update() using pose buffers filled in postPhysicsUpdate().

    // Animated materials (simple emissive pulse).
    for (const entry of this.animatedMaterials) {
      const pulse = 0.5 + 0.5 * Math.sin(this.simTime * entry.speed);
      entry.mat.emissiveIntensity = entry.baseIntensity + pulse * entry.baseIntensity * 1.35;
    }

    // Lightning light CPU flicker (minimal — everything else is TSL-driven).
    if (this.vfxLightningLight) {
      this.vfxLightningLight.intensity = 8 + Math.random() * 4;
    }

    // Sparkle particles
    this.sparkleParticles?.update(dt);

    // Dust motes gentle drift.
    for (const mote of this.dustMotes) {
      const t = this.simTime * mote.speed + mote.phase;
      mote.sprite.position.set(
        mote.origin.x + Math.sin(t * 0.7) * 1.2,
        mote.origin.y + Math.sin(t * 0.5) * 0.6,
        mote.origin.z + Math.cos(t * 0.6) * 1.0,
      );
      mote.sprite.material.rotation = t * 0.2;
    }
  }

  /** Runs after physics step: capture poses for interpolation. */
  postPhysicsUpdate(_dt: number): void {
    for (const item of this.dynamicBodies) {
      const p = item.body.translation();
      const r = item.body.rotation();
      if (!item.hasPose) {
        item.prevPos.set(p.x, p.y, p.z);
        item.currPos.set(p.x, p.y, p.z);
        item.prevQuat.set(r.x, r.y, r.z, r.w);
        item.currQuat.set(r.x, r.y, r.z, r.w);
        item.hasPose = true;
      } else {
        item.prevPos.copy(item.currPos);
        item.prevQuat.copy(item.currQuat);
        item.currPos.set(p.x, p.y, p.z);
        item.currQuat.set(r.x, r.y, r.z, r.w);
      }
    }
  }

  /** Render-frame interpolation for dynamic body visuals. */
  update(dt: number, alpha: number): void {
    for (const item of this.dynamicBodies) {
      if (!item.hasPose) continue;
      item.mesh.position.lerpVectors(item.prevPos, item.currPos, alpha);
      item.mesh.quaternion.slerpQuaternions(item.prevQuat, item.currQuat, alpha);
    }
    // VFX showcase animations — visual-only, runs at render rate for smooth animation
    for (const cb of this.vfxUpdateCallbacks) cb(dt);
  }

  /** Keep directional light near player for stable, sharp shadows. */
  updateLighting(playerPos: THREE.Vector3): void {
    this.lighting.updateLighting(playerPos);
  }

  private async loadGLTF(name: string): Promise<void> {
    const gltf = await this.assetLoader.load(`/assets/levels/${name}.glb`);
    const root = gltf.scene;

    const parsed = this.meshParser.parse(root);
    this.levelValidator.validate(parsed, name);

    const _worldPos = new THREE.Vector3();
    const _worldQuat = new THREE.Quaternion();

    for (const entry of parsed) {
      switch (entry.type) {
        case "spawnpoint":
          entry.object.updateWorldMatrix(true, false);
          entry.object.getWorldPosition(_worldPos);
          entry.object.getWorldQuaternion(_worldQuat);
          this.spawnPoint = {
            position: _worldPos.clone(),
            rotation: new THREE.Euler().setFromQuaternion(_worldQuat),
          };
          break;

        case "collider": {
          if (entry.mesh) {
            entry.mesh.visible = false;
            this.bakeWorldTransformAndAdd(entry.mesh);
            const collider = this.colliderFactory.createTrimesh(entry.mesh);
            this.levelColliders.push(collider);
            this.levelObjects.push(entry.mesh);
          } else {
            // Non-mesh collider node (e.g. empty/group tagged as collider).
            // Create a box collider from the node's world-space bounding box.
            entry.object.updateWorldMatrix(true, true);
            const box = new THREE.Box3().setFromObject(entry.object);
            if (!box.isEmpty()) {
              const center = box.getCenter(new THREE.Vector3());
              const size = box.getSize(new THREE.Vector3());
              const bodyDesc = RAPIER.RigidBodyDesc.fixed().setTranslation(center.x, center.y, center.z);
              const body = this.physicsWorld.world.createRigidBody(bodyDesc);
              const colliderDesc = RAPIER.ColliderDesc.cuboid(
                Math.max(size.x / 2, 0.01),
                Math.max(size.y / 2, 0.01),
                Math.max(size.z / 2, 0.01),
              );
              const collider = this.physicsWorld.world.createCollider(colliderDesc, body);
              this.levelBodies.push(body);
              this.levelColliders.push(collider);
            }
          }
          break;
        }

        case "sensor": {
          if (entry.mesh) {
            const { collider, body } = this.colliderFactory.createSensor(entry.mesh);
            this.levelColliders.push(collider);
            this.levelBodies.push(body);
          } else {
            // Non-mesh sensor node — create a box sensor from bounding box.
            entry.object.updateWorldMatrix(true, true);
            const box = new THREE.Box3().setFromObject(entry.object);
            if (!box.isEmpty()) {
              const center = box.getCenter(new THREE.Vector3());
              const size = box.getSize(new THREE.Vector3());
              const bodyDesc = RAPIER.RigidBodyDesc.fixed().setTranslation(center.x, center.y, center.z);
              const body = this.physicsWorld.world.createRigidBody(bodyDesc);
              const colliderDesc = RAPIER.ColliderDesc.cuboid(
                Math.max(size.x / 2, 0.01),
                Math.max(size.y / 2, 0.01),
                Math.max(size.z / 2, 0.01),
              ).setSensor(true);
              const collider = this.physicsWorld.world.createCollider(colliderDesc, body);
              this.levelBodies.push(body);
              this.levelColliders.push(collider);
            } else {
              console.warn(
                "[LevelManager] Sensor node has no mesh and empty bounding box, skipped:",
                entry.object.name,
              );
            }
          }
          break;
        }

        case "visual":
          if (!entry.mesh) break;
          entry.mesh.castShadow = true;
          entry.mesh.receiveShadow = true;
          this.bakeWorldTransformAndAdd(entry.mesh);
          this.levelObjects.push(entry.mesh);
          break;

        case "navmesh":
          // Future use — skip for now
          break;
      }
    }
  }

  /** Bake world transform into mesh and add to scene. Preserves hierarchy transforms. */
  private bakeWorldTransformAndAdd(mesh: THREE.Mesh): void {
    mesh.updateWorldMatrix(true, false);
    mesh.position.setFromMatrixPosition(mesh.matrixWorld);
    mesh.quaternion.setFromRotationMatrix(mesh.matrixWorld);
    mesh.scale.setFromMatrixScale(mesh.matrixWorld);
    this.scene.add(mesh);
  }

  /**
   * Delegate procedural level construction to ProceduralBuilder and absorb its results.
   */
  private async buildProcedural(stationFilter: ShowcaseStationKey | null): Promise<void> {
    const builder = new ProceduralBuilder(
      this.scene,
      this.physicsWorld,
      this.textureAnisotropy,
      this._loadGeneration,
      stationFilter,
      this.supportsAdvancedGpuEffects,
    );
    await builder.build((progress) => {
      this.eventBus.emit("loading:progress", { progress });
    });
    const result = builder.getResult();

    // Take ownership of the builder's arrays by reference, NOT by copying.
    // This is critical because createVfxBay is fire-and-forget async — it
    // pushes to the meshes/colliders/bodies arrays after dynamic imports
    // resolve.  If we spread-copied we would miss those late additions.
    this.levelObjects = result.meshes;
    this.levelColliders = result.colliders;
    this.levelBodies = result.bodies;
    this.movingPlatforms = result.movingPlatforms;
    this.floatingPlatforms = result.floatingPlatforms;
    this.dynamicBodies = result.dynamicBodies;
    this.ladderZones = result.ladderZones;
    this.animatedMaterials = result.animatedMaterials;
    this.dustMotes = result.dustMotes;
    this.sparkleParticles = result.sparkleParticles;
    this.spawnPoint = result.spawnPoint;
    this.vfxLightningLight = result.vfxLightningLight;
    this.navMeshManager = result.navMeshManager;
    this.navDebugOverlay = result.navDebugOverlay;
    this.vfxDisposeCallbacks = result.vfxDisposeCallbacks;
    this.vfxUpdateCallbacks = result.vfxUpdateCallbacks;
  }

  private addLighting(): void {
    const lightObjects = this.lighting.addLighting();
    this.levelObjects.push(...lightObjects);
  }

  dispose(): void {
    this.unload();
    this.assetLoader.clearAll();
  }
}
