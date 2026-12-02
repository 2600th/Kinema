import type { EventBus } from "@core/EventBus";
import type { RuntimeSystem } from "@core/RuntimeSystem";
import { TOY_PALETTE } from "@level/style/toyStyle";
import {
  createDefaultQueryFilter,
  createFindNearestPolyResult,
  findNearestPoly,
  findRandomPoint,
  type NavMesh,
  type NodeRef,
  type QueryFilter,
  type Vec3,
} from "navcat";
import { crowd, floodFillNavMesh } from "navcat/blocks";
import * as THREE from "three";
import { CREATURE_RADIUS, CreatureRig, type CreatureSpecies, disposeCreatureAssets } from "./CreatureRig";
import {
  type ChomperBrainState,
  chomperSpeedFor,
  createChomperBrain,
  pickFleePoint,
  resolveCreatureContact,
  squashChomper,
  stepChomperBrain,
} from "./creatureBrain";

/** What the system needs from the player (kept narrow so tests and other heroes can supply it). */
export interface CreaturePlayer {
  readonly isActive: boolean;
  readonly groundPosition: THREE.Vector3;
  readonly renderPosition: THREE.Vector3;
  readonly verticalVelocity: number;
  launch(upSpeed: number): void;
  knockback(dirX: number, dirZ: number, horizontalSpeed: number, upSpeed: number): void;
}

export interface CreatureHealth {
  isInvulnerable(): boolean;
  applyEnemyDamage(position: THREE.Vector3): unknown;
}

interface CreatureNavMesh {
  getNavMesh(): NavMesh | null;
  getReachableFilter(): QueryFilter | null;
}

export interface CreatureNavSource {
  getNavMeshManager(): CreatureNavMesh | null;
  /** Spots where the level editor placed a creature of this kind ("chomper", "critter"). */
  getMarkers(brushId: string): { position: THREE.Vector3 }[];
  /** Builds a navmesh over a custom level's solid ground, for the creatures placed in it. */
  buildCustomNavMesh(): CreatureNavMesh | null;
}

export interface CreatureDebugEntry {
  species: CreatureSpecies;
  mode: string;
  position: { x: number; y: number; z: number };
}

interface Creature {
  species: CreatureSpecies;
  rig: CreatureRig;
  agentId: string;
  /** The polygons this creature may walk to (the stretch of navmesh it stands on). */
  filter: QueryFilter;
  brain: ChomperBrainState | null;
  /** Seconds until the next repath / wander decision. */
  thinkTimer: number;
  /** Critter: still fleeing for this long. */
  fleeTime: number;
  /** Debug redirect (T mode) overrides wandering for this long. */
  commandTime: number;
  contactCooldown: number;
  prev: THREE.Vector3;
  curr: THREE.Vector3;
}

const CRITTER_COLORS = [TOY_PALETTE.mint, TOY_PALETTE.sky, TOY_PALETTE.lilac, TOY_PALETTE.sunny, TOY_PALETTE.aqua];
const CRITTER_COUNT = 6;
const CHOMPER_COUNT = 3;
const CRITTER_RADIUS = CREATURE_RADIUS.critter;
const CHOMPER_RADIUS = CREATURE_RADIUS.chomper;
const CHOMPER_COLORS = [TOY_PALETTE.berry, TOY_PALETTE.grape];
const PLAYER_RADIUS = 0.35;
const CRITTER_FLEE_RADIUS = 4;
const CRITTER_WANDER_SPEED = 1.1;
const CRITTER_FLEE_SPEED = 3.4;
const STOMP_BOUNCE_SPEED = 9.5;
const CRITTER_BOUNCE_SPEED = 11;
const RANDOM_POINT_RETRIES = 8;

/**
 * Navmesh creatures for the navigation showcase: friendly critters wander and scatter when the
 * hero comes near; chompers patrol, spot the hero ("!"), chase along the navmesh and can be
 * stomped flat. Movement is a navcat crowd (path planning, steering, avoidance); behaviour lives
 * in creatureBrain.ts and visuals in CreatureRig.ts.
 */
export class CreatureSystem implements RuntimeSystem {
  readonly id = "creatures";

  private creatures: Creature[] = [];
  private crowdInstance: crowd.Crowd | null = null;
  private navMesh: NavMesh | null = null;
  private filter: QueryFilter = createDefaultQueryFilter();
  private readonly nearest = createFindNearestPolyResult();
  private readonly playerPoint: Vec3 = [0, 0, 0];
  private playerNodeRef: NodeRef | null = null;
  private playerTargetable = false;
  private readonly lookTarget = new THREE.Vector3();
  private readonly eventPosition = new THREE.Vector3();
  private readonly random = Math.random;

  constructor(
    private readonly scene: THREE.Scene,
    private readonly eventBus: EventBus,
    private readonly player: CreaturePlayer,
    private readonly vehicles: { isActive(): boolean },
    private readonly health: CreatureHealth,
    private readonly nav: CreatureNavSource,
  ) {}

  setupLevel(): void {
    this.populate();
  }

  /** A level from the editor: one live creature walks from each Chomper and Critter piece. */
  setupCustomLevel(): void {
    this.clear();
    const chompers = this.nav.getMarkers("chomper");
    const critters = this.nav.getMarkers("critter");
    if (chompers.length + critters.length === 0) return;
    const navMesh = this.nav.buildCustomNavMesh()?.getNavMesh() ?? null;
    if (!navMesh) return;
    this.navMesh = navMesh;
    this.filter = createDefaultQueryFilter();
    this.crowdInstance = crowd.create(CHOMPER_RADIUS + 0.1);

    // Creatures on the same stretch of ground share one "where can I walk" filter.
    const grounds: { polys: Set<NodeRef>; filter: QueryFilter }[] = [];
    const groundAt = (nodeRef: NodeRef): QueryFilter => {
      let ground = grounds.find((entry) => entry.polys.has(nodeRef));
      if (!ground) {
        const polys = new Set<NodeRef>(floodFillNavMesh(navMesh, [nodeRef]).reachable);
        const base = this.filter;
        ground = { polys, filter: { passFilter: (ref: NodeRef) => polys.has(ref), getCost: base.getCost.bind(base) } };
        grounds.push(ground);
      }
      return ground.filter;
    };
    const place = (species: CreatureSpecies, markers: { position: THREE.Vector3 }[], colors: readonly number[]) => {
      markers.forEach((marker, index) => {
        const p = marker.position;
        findNearestPoly(this.nearest, navMesh, [p.x, p.y, p.z], [1.5, 2, 1.5], this.filter);
        // A creature placed in mid-air or on a ledge too small to walk has nowhere to go.
        if (!this.nearest.success) return;
        const position: Vec3 = [this.nearest.position[0], this.nearest.position[1], this.nearest.position[2]];
        this.spawn(species, colors[index % colors.length], TOY_PALETTE.sunny, CREATURE_RADIUS[species], {
          position,
          filter: groundAt(this.nearest.nodeRef),
        });
      });
    };
    place("critter", critters, CRITTER_COLORS);
    place("chomper", chompers, CHOMPER_COLORS);
  }

  setupStation(key: string): void {
    // The creature garden bay, and the garden the Sky Garden Run passes through.
    if (key === "navigation" || key === "adventure") this.populate();
  }

  teardownLevel(): void {
    this.clear();
  }

  dispose(): void {
    this.clear();
  }

  get count(): number {
    return this.creatures.length;
  }

  /** Snapshot for debugging and e2e tests. */
  listCreatures(): CreatureDebugEntry[] {
    return this.creatures.map((c) => ({
      species: c.species,
      mode: c.brain?.mode ?? (c.fleeTime > 0 ? "flee" : "wander"),
      position: { x: c.curr.x, y: c.curr.y, z: c.curr.z },
    }));
  }

  /** Debug/T-mode: send the nearest critter to a point. Returns a handle to flash it. */
  requestTargetForNearest(point: THREE.Vector3): { highlight(): void } | null {
    if (!this.crowdInstance || !this.navMesh) return null;
    let best: Creature | null = null;
    let bestDist = Infinity;
    for (const c of this.creatures) {
      if (c.species !== "critter") continue;
      const d = c.curr.distanceToSquared(point);
      if (d < bestDist) {
        bestDist = d;
        best = c;
      }
    }
    if (!best) return null;
    findNearestPoly(this.nearest, this.navMesh, [point.x, point.y, point.z], [2, 4, 2], this.filter);
    if (!this.nearest.success) return null;
    const agent = this.crowdInstance.agents[best.agentId];
    if (agent) agent.maxSpeed = CRITTER_FLEE_SPEED * 0.8;
    crowd.requestMoveTarget(this.crowdInstance, best.agentId, this.nearest.nodeRef, this.nearest.position);
    best.commandTime = 8;
    const rig = best.rig;
    return {
      highlight: () => {
        rig.hop(4);
        rig.showAlert(0.8);
      },
    };
  }

  fixedUpdate(dt: number): void {
    const crowdInstance = this.crowdInstance;
    const navMesh = this.navMesh;
    if (!crowdInstance || !navMesh || this.creatures.length === 0) return;

    this.sensePlayer(navMesh);
    const feet = this.player.groundPosition;

    for (const c of this.creatures) {
      const agent = crowdInstance.agents[c.agentId];
      if (!agent) continue;
      c.thinkTimer -= dt;
      c.contactCooldown = Math.max(0, c.contactCooldown - dt);
      const dist = Math.hypot(feet.x - c.curr.x, feet.z - c.curr.z);
      if (c.brain) this.thinkChomper(c, c.brain, agent, dist, dt);
      else this.thinkCritter(c, agent, dist, dt);
    }

    crowd.update(crowdInstance, navMesh, dt);

    for (const c of this.creatures) {
      const agent = crowdInstance.agents[c.agentId];
      if (!agent) continue;
      c.prev.copy(c.curr);
      c.curr.set(agent.position[0], agent.position[1], agent.position[2]);
    }

    this.resolveContacts();
  }

  update(dt: number, alpha: number): void {
    if (!this.crowdInstance) return;
    this.lookTarget.copy(this.player.renderPosition);
    const hasLookTarget = this.player.isActive && !this.vehicles.isActive();
    for (const c of this.creatures) {
      const agent = this.crowdInstance.agents[c.agentId];
      c.rig.root.position.lerpVectors(c.prev, c.curr, alpha);
      const vx = agent?.velocity[0] ?? 0;
      const vz = agent?.velocity[2] ?? 0;
      const mode = c.brain?.mode;
      const watching = mode === "alert" || mode === "giveUp" || (mode === "chase" && Math.hypot(vx, vz) < 0.3);
      const near = c.curr.distanceTo(this.player.groundPosition) < 9;
      c.rig.update(dt, vx, vz, hasLookTarget && near ? this.lookTarget : null, watching);
    }
  }

  private populate(): void {
    this.clear();
    const manager = this.nav.getNavMeshManager();
    const navMesh = manager?.getNavMesh() ?? null;
    if (!navMesh) return;
    this.navMesh = navMesh;
    this.filter = manager?.getReachableFilter() ?? createDefaultQueryFilter();
    this.crowdInstance = crowd.create(CHOMPER_RADIUS + 0.1);

    for (let i = 0; i < CRITTER_COUNT; i++) {
      this.spawn("critter", CRITTER_COLORS[i % CRITTER_COLORS.length], TOY_PALETTE.sunny, CRITTER_RADIUS);
    }
    for (let i = 0; i < CHOMPER_COUNT; i++) {
      this.spawn("chomper", CHOMPER_COLORS[i % CHOMPER_COLORS.length], TOY_PALETTE.sunny, CHOMPER_RADIUS);
    }
  }

  /** Adds a creature at `at`, or at a random spot of the shared navmesh when no place is given. */
  private spawn(
    species: CreatureSpecies,
    bodyColor: number,
    accentColor: number,
    radius: number,
    at?: { position: Vec3; filter: QueryFilter },
  ): void {
    if (!this.crowdInstance || !this.navMesh) return;
    const filter = at?.filter ?? this.filter;
    const point = at ?? this.randomPoint(filter);
    if (!point) return;
    const rig = new CreatureRig({ species, bodyColor, accentColor, radius });
    rig.root.position.set(point.position[0], point.position[1], point.position[2]);
    rig.root.rotation.y = this.random() * Math.PI * 2;
    this.scene.add(rig.root);

    const agentId = crowd.addAgent(this.crowdInstance, this.navMesh, point.position, {
      radius,
      height: radius * 2,
      maxAcceleration: species === "chomper" ? 10 : 14,
      maxSpeed: species === "chomper" ? chomperSpeedFor("patrol") : CRITTER_WANDER_SPEED,
      collisionQueryRange: radius * 8,
      separationWeight: 2,
      updateFlags:
        crowd.CrowdUpdateFlags.ANTICIPATE_TURNS |
        crowd.CrowdUpdateFlags.OBSTACLE_AVOIDANCE |
        crowd.CrowdUpdateFlags.SEPARATION |
        crowd.CrowdUpdateFlags.OPTIMIZE_VIS |
        crowd.CrowdUpdateFlags.OPTIMIZE_TOPO,
      queryFilter: filter,
    });

    const position = rig.root.position.clone();
    this.creatures.push({
      species,
      rig,
      agentId,
      filter,
      brain: species === "chomper" ? createChomperBrain() : null,
      thinkTimer: this.random() * 2,
      fleeTime: 0,
      commandTime: 0,
      contactCooldown: 0,
      prev: position.clone(),
      curr: position,
    });
  }

  private clear(): void {
    for (const c of this.creatures) {
      if (this.crowdInstance) crowd.removeAgent(this.crowdInstance, c.agentId);
      c.rig.dispose();
    }
    if (this.creatures.length > 0) disposeCreatureAssets();
    this.creatures = [];
    this.crowdInstance = null;
    this.navMesh = null;
  }

  private randomPoint(filter: QueryFilter): { position: Vec3; nodeRef: NodeRef } | null {
    if (!this.navMesh) return null;
    for (let i = 0; i < RANDOM_POINT_RETRIES; i++) {
      const result = findRandomPoint(this.navMesh, filter, this.random);
      if (result.success) return result;
    }
    return null;
  }

  /** The player counts as targetable only on foot and standing on this navmesh. */
  private sensePlayer(navMesh: NavMesh): void {
    this.playerTargetable = false;
    this.playerNodeRef = null;
    if (!this.player.isActive || this.vehicles.isActive()) return;
    const feet = this.player.groundPosition;
    this.playerPoint[0] = feet.x;
    this.playerPoint[1] = feet.y;
    this.playerPoint[2] = feet.z;
    findNearestPoly(this.nearest, navMesh, this.playerPoint, [0.6, 1.2, 0.6], this.filter);
    if (!this.nearest.success) return;
    const p = this.nearest.position;
    if (Math.hypot(p[0] - feet.x, p[2] - feet.z) > 0.7 || Math.abs(p[1] - feet.y) > 1.2) return;
    this.playerTargetable = true;
    this.playerNodeRef = this.nearest.nodeRef;
    this.playerPoint[0] = p[0];
    this.playerPoint[1] = p[1];
    this.playerPoint[2] = p[2];
  }

  private thinkChomper(c: Creature, brain: ChomperBrainState, agent: crowd.Agent, dist: number, dt: number): void {
    const crowdInstance = this.crowdInstance;
    if (!crowdInstance) return;
    const changed = stepChomperBrain(brain, { distanceToPlayer: dist, playerTargetable: this.playerTargetable }, dt);
    agent.maxSpeed = chomperSpeedFor(brain.mode);
    c.rig.setAggro(brain.mode === "chase");

    if (changed) {
      if (brain.mode === "alert") {
        c.rig.showAlert(0.9);
        c.rig.hop(4.2);
        this.eventBus.emit("creature:alerted", { position: this.eventPosition.copy(c.curr) });
      }
      if (brain.mode === "patrol" && c.rig.look.species === "chomper") c.rig.setFlattened(false);
      if (brain.mode !== "chase" && brain.mode !== "patrol") crowd.resetMoveTarget(crowdInstance, c.agentId);
      c.thinkTimer = 0;
    }

    if (brain.mode === "chase" && c.thinkTimer <= 0 && this.playerNodeRef !== null) {
      crowd.requestMoveTarget(crowdInstance, c.agentId, this.playerNodeRef, this.playerPoint);
      c.thinkTimer = 0.25;
    } else if (brain.mode === "patrol" && c.thinkTimer <= 0) {
      const target = this.randomPoint(c.filter);
      if (target) crowd.requestMoveTarget(crowdInstance, c.agentId, target.nodeRef, target.position);
      c.thinkTimer = 3 + this.random() * 4;
    }
  }

  private thinkCritter(c: Creature, agent: crowd.Agent, dist: number, dt: number): void {
    const crowdInstance = this.crowdInstance;
    if (!crowdInstance) return;
    c.commandTime = Math.max(0, c.commandTime - dt);
    c.fleeTime = Math.max(0, c.fleeTime - dt);
    if (c.commandTime > 0) return;

    const threatened = this.playerTargetable && dist < CRITTER_FLEE_RADIUS;
    if (threatened && (c.fleeTime <= 0 || c.thinkTimer <= 0)) {
      if (c.fleeTime <= 0) c.rig.hop(3.4);
      const feet = this.player.groundPosition;
      const candidates: Array<{ x: number; z: number; position: Vec3; nodeRef: NodeRef }> = [];
      for (let i = 0; i < 6; i++) {
        const p = this.randomPoint(c.filter);
        if (p) candidates.push({ x: p.position[0], z: p.position[2], position: p.position, nodeRef: p.nodeRef });
      }
      const flee = pickFleePoint(candidates, c.curr, feet);
      if (flee) crowd.requestMoveTarget(crowdInstance, c.agentId, flee.nodeRef, flee.position);
      agent.maxSpeed = CRITTER_FLEE_SPEED;
      c.fleeTime = 1.6;
      c.thinkTimer = 0.6;
      return;
    }

    if (c.fleeTime > 0) return;
    agent.maxSpeed = CRITTER_WANDER_SPEED;
    if (c.thinkTimer <= 0) {
      // Wander with pauses: half the time stand and look around, otherwise toddle somewhere new.
      if (this.random() < 0.5) {
        crowd.resetMoveTarget(crowdInstance, c.agentId);
      } else {
        const target = this.randomPoint(c.filter);
        if (target) crowd.requestMoveTarget(crowdInstance, c.agentId, target.nodeRef, target.position);
      }
      if (this.random() < 0.25) c.rig.hop(2.6);
      c.thinkTimer = 1.5 + this.random() * 3;
    }
  }

  private resolveContacts(): void {
    if (!this.player.isActive || this.vehicles.isActive()) return;
    const feet = this.player.groundPosition;
    for (const c of this.creatures) {
      if (c.contactCooldown > 0) continue;
      if (c.brain?.mode === "squashed") continue;
      const contact = resolveCreatureContact({
        dx: feet.x - c.curr.x,
        dz: feet.z - c.curr.z,
        playerFeetY: feet.y,
        playerVelocityY: this.player.verticalVelocity,
        playerRadius: PLAYER_RADIUS,
        creatureBaseY: c.curr.y,
        creatureHeight: c.rig.height,
        creatureRadius: c.rig.look.radius,
      });
      if (!contact) continue;
      c.contactCooldown = 0.35;
      this.eventPosition.set(c.curr.x, c.curr.y + c.rig.height, c.curr.z);

      if (contact === "stomp") {
        if (c.brain) {
          squashChomper(c.brain);
          c.rig.setFlattened(true);
          if (this.crowdInstance) crowd.resetMoveTarget(this.crowdInstance, c.agentId);
          this.player.launch(STOMP_BOUNCE_SPEED);
        } else {
          // Critters are springy: landing on one bounces the hero extra high.
          c.rig.hop(2);
          this.player.launch(CRITTER_BOUNCE_SPEED);
          c.fleeTime = 0;
        }
        this.eventBus.emit("creature:stomped", { species: c.species, position: this.eventPosition });
        continue;
      }

      const awayX = feet.x - c.curr.x;
      const awayZ = feet.z - c.curr.z;
      if (c.brain) {
        if (!this.health.isInvulnerable()) {
          this.health.applyEnemyDamage(this.eventPosition);
          this.player.knockback(awayX, awayZ, 7, 5.5);
        }
        c.rig.hop(3);
        c.contactCooldown = 1;
      } else {
        // Bumping a critter just startles it.
        c.rig.hop(3.6);
        c.fleeTime = 0;
        c.thinkTimer = 0;
      }
    }
  }
}
