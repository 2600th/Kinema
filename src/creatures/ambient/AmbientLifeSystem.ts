import { COLLISION_GROUP_WORLD } from "@core/constants";
import type { RuntimeSystem } from "@core/RuntimeSystem";
import RAPIER from "@dimforge/rapier3d";
import type { ShowcaseStationKey } from "@level/ShowcaseLayout";
import { paintedMesh } from "@level/style/paint";
import type { PhysicsWorld } from "@physics/PhysicsWorld";
import * as THREE from "three";
import { type AmbientSpot, PEEPER_COLORS, planAmbientLife } from "./ambientLayout";
import { BlinkToy } from "./BlinkToy";
import { createBirdGeometries, Flock } from "./Flock";
import { ballisticVelocity } from "./ik";
import { PEEPER_BEADS, Peeper } from "./Peeper";
import { COCONUT_RADIUS, createCoconutGeometry, TreeMonkey } from "./TreeMonkey";

/** What the ambient life needs to know about the hero. */
export interface AmbientPlayer {
  readonly isActive: boolean;
  readonly renderPosition: THREE.Vector3;
  readonly isGrounded: boolean;
}

interface Coconut {
  mesh: THREE.Mesh;
  body: RAPIER.RigidBody;
  prev: THREE.Vector3;
  curr: THREE.Vector3;
  life: number;
}

/** Physics has to have stepped once before the level's ground can be found by a ray. */
const SETTLE_STEPS = 3;
const BIRDS_PER_FLOCK = 6;
const BEAD_RADIUS = 0.085;
const HEAD_ABOVE_CENTER = 0.45;
const GRAVITY = 9.81;
const COCONUT_SECONDS = 7;
const MAX_COCONUTS = 8;
/** Creatures farther than this from the hero are left as they are. */
const ACTIVE_RANGE = 45;

const _ray = new RAPIER.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: -1, z: 0 });
const _identity = { x: 0, y: 0, z: 0, w: 1 };
const _probe = new RAPIER.Ball(0.5);
const _pose = new THREE.Object3D();
const _color = new THREE.Color();
const _head = new THREE.Vector3();
const _heroVelocity = new THREE.Vector3();
const _aim = new THREE.Vector3();
const _launch = new THREE.Vector3();

/**
 * The life at the edges of the level: jack-in-the-boxes that pop up to watch the hero, birds
 * that scatter underfoot, monkeys lobbing coconuts from the trees and a toy that changes when
 * nobody is looking. None of it is needed to play; all of it reacts to the hero being near.
 */
export class AmbientLifeSystem implements RuntimeSystem {
  readonly id = "ambient-life";

  private peepers: Peeper[] = [];
  private flocks: Flock[] = [];
  private monkeys: TreeMonkey[] = [];
  private toys: BlinkToy[] = [];
  private coconuts: Coconut[] = [];
  private objects: THREE.Object3D[] = [];
  private beads: THREE.InstancedMesh | null = null;
  private birds: THREE.InstancedMesh[] = [];
  /** A level is loaded and waiting for physics to settle before it is populated. */
  private pending: { station: ShowcaseStationKey | null; steps: number } | null = null;
  private time = 0;
  private readonly lastHero = new THREE.Vector3();
  private random = createRandom(1);

  constructor(
    private readonly scene: THREE.Scene,
    private readonly physicsWorld: PhysicsWorld,
    private readonly player: AmbientPlayer,
    private readonly camera: THREE.Camera,
  ) {}

  setupLevel(): void {
    this.clear();
    this.pending = { station: null, steps: SETTLE_STEPS };
  }

  setupStation(key: ShowcaseStationKey): void {
    this.clear();
    this.pending = { station: key, steps: SETTLE_STEPS };
  }

  setupCustomLevel(): void {
    this.clear();
  }

  teardownLevel(): void {
    this.clear();
  }

  dispose(): void {
    this.clear();
  }

  /** How many of each kind are alive, and how many have noticed the hero: for tests and debugging. */
  census(): {
    peepers: number;
    peepersAwake: number;
    birds: number;
    birdsAloft: number;
    monkeys: number;
    blinkToys: number;
    coconuts: number;
  } {
    let birdsAloft = 0;
    for (const flock of this.flocks) for (const bird of flock.birds) if (bird.flying) birdsAloft++;
    return {
      peepers: this.peepers.length,
      peepersAwake: this.peepers.filter((peeper) => peeper.state.awake).length,
      birds: this.flocks.length * BIRDS_PER_FLOCK,
      birdsAloft,
      monkeys: this.monkeys.length,
      blinkToys: this.toys.length,
      coconuts: this.coconuts.length,
    };
  }

  fixedUpdate(): void {
    if (this.pending && --this.pending.steps <= 0) {
      const { station } = this.pending;
      this.pending = null;
      this.populate(station);
    }
    for (const coconut of this.coconuts) {
      const at = coconut.body.translation();
      coconut.prev.copy(coconut.curr);
      coconut.curr.set(at.x, at.y, at.z);
    }
  }

  update(dt: number, alpha: number): void {
    if (this.objects.length === 0) return;
    this.time += dt;
    const hero = this.player.renderPosition;
    const present = this.player.isActive;
    _heroVelocity.subVectors(hero, this.lastHero).multiplyScalar(dt > 0 ? 1 / dt : 0);
    // A teleport or respawn is not a sprint.
    if (_heroVelocity.lengthSq() > 400) _heroVelocity.set(0, 0, 0);
    this.lastHero.copy(hero);
    _head.copy(hero);
    _head.y += HEAD_ABOVE_CENTER;
    const rangeTo = (position: THREE.Vector3) =>
      present ? Math.hypot(hero.x - position.x, hero.z - position.z) : Number.POSITIVE_INFINITY;

    this.peepers.forEach((peeper, index) => {
      const distance = rangeTo(peeper.root.position);
      if (distance < ACTIVE_RANGE || peeper.state.extend > 0.01) {
        peeper.update(dt, this.time, _head, { distance, heroAirborne: !this.player.isGrounded });
      }
      this.writeBeads(peeper, index);
    });
    if (this.beads) this.beads.instanceMatrix.needsUpdate = true;

    this.flocks.forEach((flock, index) => {
      if (present && rangeTo(flock.center) < ACTIVE_RANGE) flock.update(dt, this.time, hero);
      flock.write(this.time, this.birds[0], this.birds[1], this.birds[2], index * BIRDS_PER_FLOCK);
    });
    for (const mesh of this.birds) mesh.instanceMatrix.needsUpdate = true;

    for (const monkey of this.monkeys) {
      const distance = rangeTo(monkey.root.position);
      if (distance > ACTIVE_RANGE) continue;
      if (monkey.update(dt, this.time, hero, distance)) this.throwCoconut(monkey.handWorld, hero, distance);
    }
    for (const toy of this.toys) toy.update(dt, this.camera);
    this.updateCoconuts(dt, alpha);
  }

  private populate(station: ShowcaseStationKey | null): void {
    const plan = planAmbientLife(station);
    this.random = createRandom(7);
    const add = (object: THREE.Object3D) => {
      this.scene.add(object);
      this.objects.push(object);
    };

    for (const spot of plan.peepers) {
      const ground = this.findGround(spot);
      if (ground === null) continue;
      const [color, accent] = PEEPER_COLORS[this.peepers.length % PEEPER_COLORS.length];
      const peeper = new Peeper(color, accent, this.peepers.length);
      peeper.root.position.set(spot.x, ground, spot.z);
      this.peepers.push(peeper);
      add(peeper.root);
      this.addSolid(spot.x, ground + 0.35, spot.z, 0.42, 0.35);
    }
    if (this.peepers.length > 0) {
      const material = new THREE.MeshStandardMaterial({ roughness: 0.42 });
      this.beads = new THREE.InstancedMesh(
        new THREE.SphereGeometry(1, 14, 10),
        material,
        this.peepers.length * PEEPER_BEADS,
      );
      this.beads.name = "Ambient_PeeperBeads";
      this.beads.frustumCulled = false;
      this.beads.castShadow = true;
      this.peepers.forEach((peeper, index) => {
        for (let i = 0; i < PEEPER_BEADS; i++) {
          this.beads?.setColorAt(index * PEEPER_BEADS + i, _color.set(peeper.beadColors[i % 2]));
        }
        this.writeBeads(peeper, index);
      });
      add(this.beads);
    }

    for (const spot of plan.flocks) {
      const ground = this.findGround(spot);
      if (ground !== null)
        this.flocks.push(new Flock(new THREE.Vector3(spot.x, ground, spot.z), BIRDS_PER_FLOCK, this.random));
    }
    if (this.flocks.length > 0) {
      const { body, wing } = createBirdGeometries();
      const material = new THREE.MeshStandardMaterial({ roughness: 0.6, side: THREE.DoubleSide });
      const count = this.flocks.length * BIRDS_PER_FLOCK;
      this.birds = [body, wing, wing].map((geometry, part) => {
        const mesh = new THREE.InstancedMesh(geometry, material, count);
        mesh.name = ["Ambient_Birds", "Ambient_BirdWingsLeft", "Ambient_BirdWingsRight"][part];
        mesh.frustumCulled = false;
        mesh.castShadow = part === 0;
        for (let i = 0; i < count; i++) mesh.setColorAt(i, _color.set(part === 0 ? Flock.colorOf(i) : 0xffffff));
        add(mesh);
        return mesh;
      });
      this.flocks.forEach((flock, index) => {
        flock.write(0, this.birds[0], this.birds[1], this.birds[2], index * BIRDS_PER_FLOCK);
      });
    }

    for (const spot of plan.blinkToys) {
      const ground = this.findGround(spot);
      if (ground === null) continue;
      const toy = new BlinkToy(this.toys.length);
      toy.root.position.set(spot.x, ground, spot.z);
      this.toys.push(toy);
      add(toy.root);
      this.addSolid(spot.x, ground + 0.25, spot.z, 0.62, 0.25);
    }

    for (const { position, treeHeight } of plan.monkeys) {
      const monkey = new TreeMonkey(treeHeight, this.monkeys.length);
      monkey.root.position.copy(position);
      this.monkeys.push(monkey);
      add(monkey.root);
    }
    this.lastHero.copy(this.player.renderPosition);
  }

  /** The height of open, solid ground at a spot, or null when there is none or it is taken. */
  private findGround(spot: AmbientSpot): number | null {
    const world = this.physicsWorld.world;
    const solid = (collider: RAPIER.Collider) => !collider.isSensor();
    _ray.origin.x = spot.x;
    _ray.origin.y = spot.y + 2.5;
    _ray.origin.z = spot.z;
    const hit = world.castRay(_ray, 5, true, undefined, undefined, undefined, undefined, solid);
    if (!hit) return null;
    const ground = _ray.origin.y - hit.timeOfImpact;
    let blocked = false;
    world.intersectionsWithShape({ x: spot.x, y: ground + 0.72, z: spot.z }, _identity, _probe, (collider) => {
      if (collider.isSensor()) return true;
      blocked = true;
      return false;
    });
    return blocked ? null : ground;
  }

  private readonly solids: RAPIER.RigidBody[] = [];

  private addSolid(x: number, y: number, z: number, radius: number, halfHeight: number): void {
    const body = this.physicsWorld.world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(x, y, z));
    body.userData = { kind: "ambient-prop" };
    this.physicsWorld.world.createCollider(
      RAPIER.ColliderDesc.cylinder(halfHeight, radius).setCollisionGroups(COLLISION_GROUP_WORLD),
      body,
    );
    this.solids.push(body);
  }

  private writeBeads(peeper: Peeper, index: number): void {
    if (!this.beads) return;
    const out = Math.min(peeper.state.extend, 1);
    for (let i = 0; i < PEEPER_BEADS; i++) {
      _pose.position.copy(peeper.joints[i + 1]).add(peeper.root.position);
      _pose.scale.setScalar(BEAD_RADIUS * out);
      _pose.updateMatrix();
      this.beads.setMatrixAt(index * PEEPER_BEADS + i, _pose.matrix);
    }
  }

  private throwCoconut(from: THREE.Vector3, hero: THREE.Vector3, distance: number): void {
    if (this.coconuts.length >= MAX_COCONUTS) this.removeCoconut(0);
    const seconds = THREE.MathUtils.clamp(distance / 8.5, 0.75, 1.35);
    // Lead a running hero a little, and miss by a bit: it is a game of catch, not target practice.
    _aim.copy(hero).addScaledVector(_heroVelocity, seconds * 0.5);
    _aim.x += (this.random() - 0.5) * 1.2;
    _aim.z += (this.random() - 0.5) * 1.2;
    ballisticVelocity(from, _aim, seconds, GRAVITY, _launch);

    const world = this.physicsWorld.world;
    const body = world.createRigidBody(
      RAPIER.RigidBodyDesc.dynamic()
        .setTranslation(from.x, from.y, from.z)
        .setLinvel(_launch.x, _launch.y, _launch.z)
        .setAngvel({ x: this.random() * 8 - 4, y: this.random() * 8 - 4, z: this.random() * 8 - 4 })
        .setLinearDamping(0.15)
        .setAngularDamping(0.5),
    );
    body.userData = { kind: "ambient-coconut" };
    world.createCollider(
      RAPIER.ColliderDesc.ball(COCONUT_RADIUS)
        .setDensity(90)
        .setRestitution(0.5)
        .setFriction(0.6)
        .setCollisionGroups(COLLISION_GROUP_WORLD),
      body,
    );
    const mesh = paintedMesh(createCoconutGeometry(), "Ambient_Coconut");
    mesh.position.copy(from);
    this.scene.add(mesh);
    this.coconuts.push({ mesh, body, prev: from.clone(), curr: from.clone(), life: COCONUT_SECONDS });
  }

  private updateCoconuts(dt: number, alpha: number): void {
    for (let i = this.coconuts.length - 1; i >= 0; i--) {
      const coconut = this.coconuts[i];
      coconut.life -= dt;
      if (coconut.life <= 0) {
        this.removeCoconut(i);
        continue;
      }
      coconut.mesh.position.lerpVectors(coconut.prev, coconut.curr, alpha);
      const turn = coconut.body.rotation();
      coconut.mesh.quaternion.set(turn.x, turn.y, turn.z, turn.w);
      coconut.mesh.scale.setScalar(Math.min(1, coconut.life / 0.4));
    }
  }

  private removeCoconut(index: number): void {
    const [coconut] = this.coconuts.splice(index, 1);
    coconut.mesh.removeFromParent();
    coconut.mesh.geometry.dispose();
    this.physicsWorld.removeBody(coconut.body);
  }

  private clear(): void {
    this.pending = null;
    while (this.coconuts.length > 0) this.removeCoconut(0);
    for (const body of this.solids) this.physicsWorld.removeBody(body);
    this.solids.length = 0;
    for (const object of this.objects) {
      object.removeFromParent();
      object.traverse((child) => {
        if (child instanceof THREE.Mesh) child.geometry.dispose();
      });
    }
    for (const mesh of [this.beads, ...this.birds]) {
      if (mesh) (mesh.material as THREE.Material).dispose();
    }
    this.objects = [];
    this.peepers = [];
    this.flocks = [];
    this.monkeys = [];
    this.toys = [];
    this.beads = null;
    this.birds = [];
    this.time = 0;
  }
}

function createRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 4294967296;
  };
}
