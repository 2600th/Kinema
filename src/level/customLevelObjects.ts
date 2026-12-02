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

/** Brushes whose collider follows their triangles instead of a box. */
const TRIMESH_BRUSHES: ReadonlySet<string> = new Set(["ramp", "stairs", "doorframe"]);

const _scale = new THREE.Vector3();
const _position = new THREE.Vector3();
const _quaternion = new THREE.Quaternion();

/** True when the object is only a marker or a folder: it never gets a collider. */
export function isNonPhysicalSource(source: ObjectSource): boolean {
  if (source.type === "brush") return isMarkerBrush(source.brush);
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
  const mesh = obj as THREE.Mesh;
  const brush = source.type === "brush" ? source.brush : undefined;
  let desc: RAPIER.ColliderDesc;

  if (brush === "pillar" && mesh.isMesh) {
    mesh.geometry.computeBoundingBox();
    const bb = mesh.geometry.boundingBox as THREE.Box3;
    const halfHeight = ((bb.max.y - bb.min.y) / 2) * sy;
    const radius = Math.max(((bb.max.x - bb.min.x) / 2) * sx, ((bb.max.z - bb.min.z) / 2) * sz);
    desc = RAPIER.ColliderDesc.cylinder(Math.max(halfHeight, 0.01), Math.max(radius, 0.01));
  } else if (brush && TRIMESH_BRUSHES.has(brush) && mesh.isMesh) {
    const position = mesh.geometry.getAttribute("position");
    const vertices = new Float32Array(position.count * 3);
    for (let i = 0; i < position.count; i++) {
      vertices[i * 3] = position.getX(i) * scale.x;
      vertices[i * 3 + 1] = position.getY(i) * scale.y;
      vertices[i * 3 + 2] = position.getZ(i) * scale.z;
    }
    const index = mesh.geometry.index;
    const indices = index ? new Uint32Array(index.array) : Uint32Array.from({ length: position.count }, (_, i) => i);
    desc = RAPIER.ColliderDesc.trimesh(vertices, indices);
  } else {
    const bounds = computeLocalBounds(obj);
    const center = bounds.getCenter(new THREE.Vector3());
    const size = bounds.getSize(new THREE.Vector3());
    desc = RAPIER.ColliderDesc.cuboid(
      Math.max((size.x * sx) / 2, 0.01),
      Math.max((size.y * sy) / 2, 0.01),
      Math.max((size.z * sz) / 2, 0.01),
    ).setTranslation(center.x * scale.x, center.y * scale.y, center.z * scale.z);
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
  const body = world.createRigidBody(bodyDesc);
  const collider = world.createCollider(buildObjectColliderDesc(obj, source), body);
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
