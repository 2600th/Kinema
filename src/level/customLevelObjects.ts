import { COLLISION_GROUP_WORLD } from "@core/constants";
import RAPIER from "@dimforge/rapier3d";
import { createBrushObject } from "@editor/brushes/Brush";
import { getBrushById, isMarkerBrush } from "@editor/brushes/index";
import type { SerializedObjectV2 } from "@editor/LevelSerializer";
import * as THREE from "three";

/**
 * How a custom-level object (one saved by the level editor) becomes a scene object and a
 * physics body. The editor and the game both go through here, so a piece collides the same
 * way while it is being edited, play-tested and played from a save.
 */

export type ObjectSource = SerializedObjectV2["source"];
export type ObjectPhysicsType = "static" | "dynamic" | "kinematic";

export interface ObjectPhysics {
  body: RAPIER.RigidBody;
  collider: RAPIER.Collider;
}

const _scale = new THREE.Vector3();
const _position = new THREE.Vector3();
const _quaternion = new THREE.Quaternion();
const _vertex = new THREE.Vector3();

/** True when the object is a marker, walk-through decoration or a folder: it never gets a collider. */
export function isNonPhysicalSource(source: ObjectSource): boolean {
  if (source.type === "brush") {
    return isMarkerBrush(source.brush) || getBrushById(source.brush ?? "")?.collider === "none";
  }
  return source.type === "primitive" && source.primitive === "group";
}

/** The scene object for a brush or primitive source. GLB sources are loaded by the caller. */
export function createSourceObject(source: ObjectSource): THREE.Object3D | null {
  if (source.type === "brush" && source.brush) {
    const brush = getBrushById(source.brush);
    return brush ? createBrushObject(brush) : null;
  }
  if (source.type === "primitive" && source.primitive) {
    if (source.primitive === "group") return new THREE.Group();
    let geometry: THREE.BufferGeometry;
    if (source.primitive === "sphere") geometry = new THREE.SphereGeometry(0.5, 16, 16);
    else if (source.primitive === "cylinder") geometry = new THREE.CylinderGeometry(0.5, 0.5, 1, 16);
    else if (source.primitive === "capsule") geometry = new THREE.CapsuleGeometry(0.4, 0.6, 6, 12);
    else if (source.primitive === "plane") geometry = new THREE.PlaneGeometry(1, 1);
    else geometry = new THREE.BoxGeometry(1, 1, 1);
    return new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ color: 0xb0c4de, roughness: 0.6 }));
  }
  return null;
}

/** Bounds of every mesh under `obj`, in `obj`'s own unscaled frame. */
function computeLocalBounds(obj: THREE.Object3D): THREE.Box3 {
  const bounds = new THREE.Box3();
  const childBounds = new THREE.Box3();
  const inverseRoot = obj.matrixWorld.clone().invert();
  const toRoot = new THREE.Matrix4();
  obj.traverse((child) => {
    if (!(child instanceof THREE.Mesh) || !child.geometry) return;
    child.geometry.computeBoundingBox();
    if (!child.geometry.boundingBox) return;
    childBounds.copy(child.geometry.boundingBox).applyMatrix4(toRoot.multiplyMatrices(inverseRoot, child.matrixWorld));
    bounds.union(childBounds);
  });
  if (bounds.isEmpty()) bounds.set(new THREE.Vector3(-0.5, -0.5, -0.5), new THREE.Vector3(0.5, 0.5, 0.5));
  return bounds;
}

/** Every triangle under `obj`, in `obj`'s own frame with its world scale applied. */
function buildTrimeshDesc(obj: THREE.Object3D, scale: THREE.Vector3): RAPIER.ColliderDesc | null {
  const vertices: number[] = [];
  const indices: number[] = [];
  const inverseRoot = obj.matrixWorld.clone().invert();
  const toRoot = new THREE.Matrix4();
  obj.traverse((child) => {
    if (!(child instanceof THREE.Mesh) || !child.geometry) return;
    const position = child.geometry.getAttribute("position");
    if (!position) return;
    toRoot.multiplyMatrices(inverseRoot, child.matrixWorld);
    const base = vertices.length / 3;
    for (let i = 0; i < position.count; i++) {
      _vertex.fromBufferAttribute(position, i).applyMatrix4(toRoot);
      vertices.push(_vertex.x * scale.x, _vertex.y * scale.y, _vertex.z * scale.z);
    }
    const index = child.geometry.index;
    if (index) for (let i = 0; i < index.count; i++) indices.push(base + index.getX(i));
    else for (let i = 0; i < position.count; i++) indices.push(base + i);
  });
  if (indices.length < 3) return null;
  return RAPIER.ColliderDesc.trimesh(new Float32Array(vertices), new Uint32Array(indices));
}

/**
 * Collider for an object, expressed in its body's frame (the body carries the object's world
 * position and rotation, the collider carries its world scale).
 */
export function buildObjectColliderDesc(obj: THREE.Object3D, source: ObjectSource): RAPIER.ColliderDesc {
  obj.updateWorldMatrix(true, true);
  const scale = obj.getWorldScale(_scale);
  const sx = Math.abs(scale.x);
  const sy = Math.abs(scale.y);
  const sz = Math.abs(scale.z);
  const shape = source.type === "brush" ? (getBrushById(source.brush ?? "")?.collider ?? "box") : "box";
  const bounds = computeLocalBounds(obj);
  const center = bounds.getCenter(new THREE.Vector3());
  const size = bounds.getSize(new THREE.Vector3());

  let desc = shape === "mesh" ? buildTrimeshDesc(obj, scale) : null;
  if (!desc && shape === "cylinder") {
    const radius = Math.max(size.x * sx, size.z * sz) / 2;
    desc = RAPIER.ColliderDesc.cylinder(Math.max((size.y * sy) / 2, 0.01), Math.max(radius, 0.01));
    desc.setTranslation(center.x * scale.x, center.y * scale.y, center.z * scale.z);
  }
  if (!desc) {
    desc = RAPIER.ColliderDesc.cuboid(
      Math.max((size.x * sx) / 2, 0.01),
      Math.max((size.y * sy) / 2, 0.01),
      Math.max((size.z * sz) / 2, 0.01),
    );
    desc.setTranslation(center.x * scale.x, center.y * scale.y, center.z * scale.z);
  }
  return desc.setCollisionGroups(COLLISION_GROUP_WORLD);
}

function createBodyDesc(type: ObjectPhysicsType): RAPIER.RigidBodyDesc {
  if (type === "dynamic") return RAPIER.RigidBodyDesc.dynamic();
  if (type === "kinematic") return RAPIER.RigidBodyDesc.kinematicPositionBased();
  return RAPIER.RigidBodyDesc.fixed();
}

/** Body and collider for an object at its current world pose, or null for markers and folders. */
export function createObjectPhysics(
  world: RAPIER.World,
  obj: THREE.Object3D,
  source: ObjectSource,
  type: ObjectPhysicsType,
): ObjectPhysics | null {
  if (isNonPhysicalSource(source)) return null;
  obj.updateWorldMatrix(true, true);
  const position = obj.getWorldPosition(_position);
  const rotation = obj.getWorldQuaternion(_quaternion);
  const bodyDesc = createBodyDesc(type);
  bodyDesc.setTranslation(position.x, position.y, position.z);
  bodyDesc.setRotation({ x: rotation.x, y: rotation.y, z: rotation.z, w: rotation.w });
  const colliderDesc = buildObjectColliderDesc(obj, source);
  // A pushable piece (a crate) carries its own weight and damping.
  const tuning = type === "dynamic" && source.type === "brush" ? getBrushById(source.brush ?? "")?.body : undefined;
  if (tuning) {
    if (tuning.linearDamping != null) bodyDesc.setLinearDamping(tuning.linearDamping);
    if (tuning.angularDamping != null) bodyDesc.setAngularDamping(tuning.angularDamping);
    if (tuning.mass != null) colliderDesc.setMass(tuning.mass);
  }
  const body = world.createRigidBody(bodyDesc);
  const collider = world.createCollider(colliderDesc, body);
  return { body, collider };
}

/** Moves a body to its object's world pose, e.g. after the editor's gizmo moved the object. */
export function syncBodyToObject(body: RAPIER.RigidBody, obj: THREE.Object3D): void {
  obj.updateWorldMatrix(true, false);
  const position = obj.getWorldPosition(_position);
  const rotation = obj.getWorldQuaternion(_quaternion);
  body.setTranslation(position, true);
  body.setRotation({ x: rotation.x, y: rotation.y, z: rotation.z, w: rotation.w }, true);
  body.setLinvel({ x: 0, y: 0, z: 0 }, true);
  body.setAngvel({ x: 0, y: 0, z: 0 }, true);
}
