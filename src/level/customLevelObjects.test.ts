import RAPIER from "@dimforge/rapier3d";
import { BRUSH_REGISTRY } from "@editor/brushes/index";
import { PhysicsWorld } from "@physics/PhysicsWorld";
import * as THREE from "three";
import { beforeAll, describe, expect, it } from "vitest";
import {
  createObjectPhysics,
  createSourceObject,
  isNonPhysicalSource,
  type ObjectSource,
  syncBodyToObject,
} from "./customLevelObjects";

const brush = (id: string): ObjectSource => ({ type: "brush", brush: id });

function build(source: ObjectSource, configure?: (obj: THREE.Object3D) => void) {
  const physics = PhysicsWorld.create();
  const scene = new THREE.Scene();
  const obj = createSourceObject(source) as THREE.Object3D;
  configure?.(obj);
  scene.add(obj);
  return { physics, obj, result: createObjectPhysics(physics.world, obj, source, "static") };
}

describe("custom level objects", () => {
  beforeAll(async () => {
    await (RAPIER as unknown as { init?: () => Promise<void> }).init?.();
  });

  it("builds an object for every brush in the palette", () => {
    for (const definition of BRUSH_REGISTRY) {
      expect(createSourceObject(brush(definition.id)), definition.id).toBeInstanceOf(THREE.Object3D);
    }
  });

  it("gives markers and folders no body", () => {
    for (const id of ["spawn", "trigger", "coin", "checkpoint", "goal", "spikes"]) {
      expect(isNonPhysicalSource(brush(id)), id).toBe(true);
      expect(build(brush(id)).result, id).toBeNull();
    }
    expect(isNonPhysicalSource({ type: "primitive", primitive: "group" })).toBe(true);
    expect(isNonPhysicalSource(brush("block"))).toBe(false);
    // A bounce pad is a real object to land on.
    expect(isNonPhysicalSource(brush("bounce"))).toBe(false);
  });

  it("follows the triangles of ramps, stairs and door frames so they can be walked", () => {
    for (const id of ["ramp", "stairs", "doorframe"]) {
      const { result } = build(brush(id));
      expect(result?.collider.shapeType(), id).toBe(RAPIER.ShapeType.TriMesh);
    }
    expect(build(brush("pillar")).result?.collider.shapeType()).toBe(RAPIER.ShapeType.Cylinder);
    expect(build(brush("block")).result?.collider.shapeType()).toBe(RAPIER.ShapeType.Cuboid);
  });

  it("leaves a walkable gap through a door frame", () => {
    const { physics, obj } = build(brush("doorframe"));
    physics.step();
    const bounds = new THREE.Box3().setFromObject(obj);
    const center = bounds.getCenter(new THREE.Vector3());
    // A ray through the middle of the opening, front to back, passes straight through.
    const hit = physics.castRay({ x: center.x, y: bounds.min.y + 0.5, z: bounds.max.z + 2 }, { x: 0, y: 0, z: -1 }, 10);
    expect(hit).toBeNull();
  });

  it("keeps a rotated block's own size and turns the body instead", () => {
    const { result } = build(brush("block"), (obj) => {
      obj.position.set(4, 1, -2);
      obj.rotation.y = Math.PI / 4;
    });
    const half = (result?.collider.shape as RAPIER.Cuboid | undefined)?.halfExtents;
    expect(half?.x).toBeCloseTo(1);
    expect(half?.y).toBeCloseTo(1);
    expect(half?.z).toBeCloseTo(1);
    const rotation = result?.body.rotation();
    expect(rotation?.y).toBeCloseTo(Math.sin(Math.PI / 8));
    expect(result?.body.translation()).toMatchObject({ x: 4, y: 1, z: -2 });
  });

  it("sizes the collider by the object's scale, including a parent's", () => {
    const parent = new THREE.Group();
    parent.scale.setScalar(2);
    const physics = PhysicsWorld.create();
    const obj = createSourceObject(brush("block")) as THREE.Object3D;
    obj.scale.set(1.5, 1, 1);
    parent.add(obj);
    new THREE.Scene().add(parent);
    const result = createObjectPhysics(physics.world, obj, brush("block"), "static");
    const half = (result?.collider.shape as RAPIER.Cuboid | undefined)?.halfExtents;
    expect(half?.x).toBeCloseTo(3);
    expect(half?.y).toBeCloseTo(2);
  });

  it("makes the body type that was asked for", () => {
    const physics = PhysicsWorld.create();
    const obj = createSourceObject(brush("block")) as THREE.Object3D;
    new THREE.Scene().add(obj);
    expect(createObjectPhysics(physics.world, obj, brush("block"), "dynamic")?.body.isDynamic()).toBe(true);
    expect(createObjectPhysics(physics.world, obj, brush("block"), "kinematic")?.body.isKinematic()).toBe(true);
    expect(createObjectPhysics(physics.world, obj, brush("block"), "static")?.body.isFixed()).toBe(true);
  });

  it("shapes scenery by what it is", () => {
    for (const id of ["tree", "pine", "rock", "gate"]) {
      expect(build(brush(id)).result?.collider.shapeType(), id).toBe(RAPIER.ShapeType.TriMesh);
    }
    expect(build(brush("mushroom")).result?.collider.shapeType()).toBe(RAPIER.ShapeType.Cylinder);
    expect(build(brush("hedge")).result?.collider.shapeType()).toBe(RAPIER.ShapeType.Cuboid);
    // Decoration to walk through, and creature markers, have no collider at all.
    for (const id of ["bush", "flowers", "balloon", "chomper", "critter"]) {
      expect(isNonPhysicalSource(brush(id)), id).toBe(true);
      expect(build(brush(id)).result, id).toBeNull();
    }
  });

  it("gives a crate its weight and marks it as something to grab", () => {
    const physics = PhysicsWorld.create();
    const obj = createSourceObject(brush("crate")) as THREE.Object3D;
    new THREE.Scene().add(obj);
    const result = createObjectPhysics(physics.world, obj, brush("crate"), "dynamic");
    physics.step();
    expect(result?.body.isDynamic()).toBe(true);
    expect(result?.body.mass()).toBeCloseTo(30, 3);
    expect(obj.userData.grabbable).toBe(true);
  });

  it("makes a mushroom a bounce pad", () => {
    expect((createSourceObject(brush("mushroom")) as THREE.Object3D).userData.bouncePad).toMatchObject({
      strength: 12,
    });
  });

  it("moves a body to where its object was dragged", () => {
    const { obj, result } = build(brush("block"));
    obj.position.set(7, 3, -1);
    obj.rotation.y = Math.PI / 2;
    syncBodyToObject(result?.body as RAPIER.RigidBody, obj);
    expect(result?.body.translation()).toMatchObject({ x: 7, y: 3, z: -1 });
    expect(result?.body.rotation().y).toBeCloseTo(Math.SQRT1_2);
  });
});
