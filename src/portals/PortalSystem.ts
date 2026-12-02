import { COLLISION_GROUP_WORLD } from "@core/constants";
import type { EventBus } from "@core/EventBus";
import type { RuntimeSystem } from "@core/RuntimeSystem";
import type { GraphicsProfile } from "@core/UserSettings";
import RAPIER from "@dimforge/rapier3d";
import { getShowcaseBayTopY, getShowcaseStationZ } from "@level/ShowcaseLayout";
import { createToyMaterial, TOY_PALETTE } from "@level/style/toyStyle";
import type { PhysicsWorld } from "@physics/PhysicsWorld";
import * as THREE from "three";
import { aimPortalCamera, PortalCamera } from "./PortalView";
import {
  crossedPortal,
  type PortalFrame,
  portalNormal,
  portalRotation,
  signedDistance,
  transferDirection,
  transferPoint,
  yawDelta,
} from "./portalMath";

/** What the portal system needs from the hero. */
export interface PortalPlayer {
  readonly isActive: boolean;
  readonly position: THREE.Vector3;
  readonly body: RAPIER.RigidBody;
  readonly renderPosition: THREE.Vector3;
  readonly facingYaw: number;
  readonly feetOffset: number;
  portalWarp(center: THREE.Vector3, velocity: THREE.Vector3, yawDelta: number): void;
}

interface RenderTargetRenderer {
  setRenderTarget(target: THREE.RenderTarget | null): void;
  render(scene: THREE.Object3D, camera: THREE.Camera): void;
}

/** What the portal system needs from the renderer. */
export interface PortalRenderHost {
  readonly scene: THREE.Scene;
  readonly camera: THREE.PerspectiveCamera;
  /** Only used for live views, which require the WebGPU pipeline (see wantsLiveViews). */
  readonly renderer: object;
  supportsAdvancedGpuEffects(): boolean;
  getGraphicsProfile(): GraphicsProfile;
  onBeforeRender(callback: () => void): () => void;
  addSceneViews(provider: () => Iterable<{ target: THREE.RenderTarget; camera: THREE.Camera }>): () => void;
}

interface Portal {
  frame: PortalFrame;
  partner: Portal | null;
  color: number;
  group: THREE.Group;
  surface: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  swirl: THREE.CanvasTexture;
  target: THREE.RenderTarget | null;
  camera: PortalCamera;
  dots: THREE.InstancedMesh;
  bounds: THREE.Sphere;
}

interface Traveller {
  body: RAPIER.RigidBody;
  mesh: THREE.Mesh;
  prev: THREE.Vector3;
  curr: THREE.Vector3;
  prevQuat: THREE.Quaternion;
  currQuat: THREE.Quaternion;
  cooldown: number;
  /** Seconds since (re)launch; launcher balls are recycled when old. */
  age: number;
  launched: boolean;
}

const UPRIGHT_HALF_WIDTH = 0.95;
const UPRIGHT_HALF_HEIGHT = 1.35;
const FLOOR_RADIUS = 1.15;
const MAX_TRANSFER_SPEED = 28;
const MIN_EXIT_SPEED = 1.5;
const VIEW_RANGE = 55;
const VIEW_RESOLUTION = 512;
const DOTS_PER_RING = 12;
const LAUNCH_INTERVAL = 2.4;
const LAUNCHED_BALLS = 6;
const LAUNCHED_LIFETIME = 9;

const _v1 = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _v3 = new THREE.Vector3();
const _q1 = new THREE.Quaternion();
const _m = new THREE.Matrix4();
const _frustum = new THREE.Frustum();

function createSwirlTexture(color: number): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    const c = new THREE.Color(color);
    const rgb = (k: number, a: number) =>
      `rgba(${Math.round(Math.min(255, c.r * 255 * k))},${Math.round(Math.min(255, c.g * 255 * k))},${Math.round(Math.min(255, c.b * 255 * k))},${a})`;
    const conic = ctx.createConicGradient(0, size / 2, size / 2);
    for (let i = 0; i <= 6; i++) conic.addColorStop(i / 6, i % 2 === 0 ? rgb(1.25, 1) : rgb(0.7, 1));
    ctx.fillStyle = conic;
    ctx.fillRect(0, 0, size, size);
    const radial = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    radial.addColorStop(0, "rgba(255,255,255,0.95)");
    radial.addColorStop(0.35, "rgba(255,255,255,0.35)");
    radial.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = radial;
    ctx.fillRect(0, 0, size, size);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.center.set(0.5, 0.5);
  return texture;
}

function ellipseTube(halfWidth: number, halfHeight: number, radius: number): THREE.TubeGeometry {
  const points = new THREE.EllipseCurve(0, 0, halfWidth, halfHeight, 0, Math.PI * 2)
    .getPoints(96)
    .map((p) => new THREE.Vector3(p.x, p.y, 0));
  points.pop();
  return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points, true), 120, radius, 12, true);
}

function flipV(geometry: THREE.BufferGeometry): void {
  const uv = geometry.getAttribute("uv");
  for (let i = 0; i < uv.count; i++) uv.setY(i, 1 - uv.getY(i));
  uv.needsUpdate = true;
}

/**
 * Physics portals ("warp rings"). Anything that passes through the front of one ring comes out
 * of the front of its partner with its velocity carried across, so momentum is conserved:
 * the hero, rolling props and a ball launcher all use the same transfer. Rings render a live
 * view of the far side through an off-axis camera (WebGPU tiers above "performance"); other
 * tiers show an animated swirl.
 *
 * The showcase bay holds a doorway pair at an angle and a floor/ceiling pair that loops a fall
 * forever. Other levels can add pairs with {@link addPair}.
 */
export class PortalSystem implements RuntimeSystem {
  readonly id = "portals";

  private portals: Portal[] = [];
  private travellers: Traveller[] = [];
  private readonly staticBodies: RAPIER.RigidBody[] = [];
  private readonly ownedObjects: THREE.Object3D[] = [];
  private readonly shadowLights: THREE.Light[] = [];
  private unsubscribeRender: (() => void) | null = null;
  private playerPrev = new THREE.Vector3();
  private playerCooldown = 0;
  private hasPlayerPrev = false;
  private time = 0;
  private warpCount = 0;
  private playerWarpCount = 0;
  private launchTimer = 1;
  private launcher: { position: THREE.Vector3; velocity: THREE.Vector3; barrel: THREE.Object3D } | null = null;
  private readonly ballMaterials = [TOY_PALETTE.coral, TOY_PALETTE.sunny, TOY_PALETTE.aqua, TOY_PALETTE.lime].map(
    (color) => createToyMaterial(color, { roughness: 0.3 }),
  );

  constructor(
    private readonly host: PortalRenderHost,
    private readonly physicsWorld: PhysicsWorld,
    private readonly eventBus: EventBus,
    private readonly player: PortalPlayer,
    private readonly camera: {
      applyPortalTurn(yawDelta: number): void;
      applyPortalTransfer(transfer: (point: THREE.Vector3) => void, yawDelta: number): void;
    },
    private readonly vehicles: { isActive(): boolean },
  ) {}

  setupLevel(): void {
    this.buildShowcase();
  }

  setupStation(key: string): void {
    if (key === "portals") this.buildShowcase();
  }

  teardownLevel(): void {
    this.clear();
  }

  dispose(): void {
    this.clear();
    for (const material of this.ballMaterials) material.dispose();
  }

  /** Portal frames and running warp counts (all travellers, and the hero alone), for debugging and tests. */
  getDebugState(): {
    warps: number;
    playerWarps: number;
    portals: Array<{ position: THREE.Vector3; normal: THREE.Vector3 }>;
  } {
    return {
      warps: this.warpCount,
      playerWarps: this.playerWarpCount,
      portals: this.portals.map((p) => ({ position: p.frame.position.clone(), normal: portalNormal(p.frame) })),
    };
  }

  /** Create two linked portals. Frames face local +Z. */
  addPair(a: PortalFrame, b: PortalFrame, colorA: number = TOY_PALETTE.coral, colorB: number = TOY_PALETTE.aqua): void {
    const pa = this.createPortal(a, colorA);
    const pb = this.createPortal(b, colorB);
    pa.partner = pb;
    pb.partner = pa;
    this.portals.push(pa, pb);
    this.ensureRenderHook();
  }

  fixedUpdate(dt: number): void {
    if (this.portals.length === 0) return;
    this.updatePlayer(dt);
    for (const t of this.travellers) {
      t.cooldown = Math.max(0, t.cooldown - dt);
      t.age += dt;
      const pos = t.body.translation();
      const rot = t.body.rotation();
      t.prev.copy(t.curr);
      t.prevQuat.copy(t.currQuat);
      t.curr.set(pos.x, pos.y, pos.z);
      t.currQuat.set(rot.x, rot.y, rot.z, rot.w);
      if (t.cooldown > 0) continue;
      for (const portal of this.portals) {
        if (!portal.partner || !crossedPortal(t.prev, t.curr, portal.frame)) continue;
        this.warpBody(t, portal, portal.partner);
        break;
      }
    }
    this.updateLauncher(dt);
  }

  update(dt: number, alpha: number): void {
    if (this.portals.length === 0) return;
    this.time += dt;
    for (const t of this.travellers) {
      t.mesh.position.lerpVectors(t.prev, t.curr, alpha);
      t.mesh.quaternion.slerpQuaternions(t.prevQuat, t.currQuat, alpha);
    }
    for (const [i, portal] of this.portals.entries()) {
      portal.swirl.rotation = this.time * (i % 2 === 0 ? 1.4 : -1.4);
      const { halfWidth, halfHeight } = portal.frame;
      for (let d = 0; d < DOTS_PER_RING; d++) {
        const angle = this.time * 1.3 + (d / DOTS_PER_RING) * Math.PI * 2;
        const pulse = 0.75 + 0.25 * Math.sin(this.time * 6 + d);
        _m.makeScale(pulse, pulse, pulse).setPosition(
          Math.cos(angle) * (halfWidth + 0.16),
          Math.sin(angle) * (halfHeight + 0.16),
          0.04,
        );
        portal.dots.setMatrixAt(d, _m);
      }
      portal.dots.instanceMatrix.needsUpdate = true;
    }
  }

  // ---------------------------------------------------------------------------

  private buildShowcase(): void {
    this.clear();
    const z = getShowcaseStationZ("portals");
    const top = getShowcaseBayTopY();
    const upright = (x: number, zOffset: number, yaw: number): PortalFrame => ({
      position: new THREE.Vector3(x, top + UPRIGHT_HALF_HEIGHT + 0.06, z + zOffset),
      quaternion: new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw),
      halfWidth: UPRIGHT_HALF_WIDTH,
      halfHeight: UPRIGHT_HALF_HEIGHT,
    });
    // Doorway pair: walk into the left ring (facing the entrance), pop out of the right one
    // facing back across the bay.
    this.addPair(upright(-9, 2.5, 0), upright(13, -2.5, -Math.PI / 2));
    // Infinite fall: a floor ring with its partner hanging overhead, facing down.
    const flat = (y: number, pitch: number): PortalFrame => ({
      position: new THREE.Vector3(3, y, z + 1),
      quaternion: new THREE.Quaternion().setFromEuler(new THREE.Euler(pitch, 0, 0)),
      halfWidth: FLOOR_RADIUS,
      halfHeight: FLOOR_RADIUS,
    });
    this.addPair(flat(top + 0.04, -Math.PI / 2), flat(top + 7.5, Math.PI / 2), TOY_PALETTE.sunny, TOY_PALETTE.grape);

    // Props to push through the doorway, and a launcher that keeps balls flying through it.
    for (const [i, offset] of [
      [-12, 5],
      [-6, 5.5],
      [-11, 4],
    ].entries()) {
      this.spawnBall(new THREE.Vector3(offset[0], top + 0.6, z + offset[1]), 0.42, i);
    }
    this.buildLauncher(new THREE.Vector3(-9, top, z + 6.2));
    this.collectShadowLights();
  }

  private createPortal(frame: PortalFrame, color: number): Portal {
    const group = new THREE.Group();
    group.name = this.portals.length === 0 ? "WarpRing_A" : `WarpRing_${this.portals.length}`;
    group.position.copy(frame.position);
    group.quaternion.copy(frame.quaternion);

    const ringMat = new THREE.MeshStandardMaterial({
      color,
      emissive: color,
      emissiveIntensity: 1.4,
      roughness: 0.25,
    });
    const ring = new THREE.Mesh(ellipseTube(frame.halfWidth + 0.04, frame.halfHeight + 0.04, 0.09), ringMat);
    const glowMat = new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity: 0.22,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const glow = new THREE.Mesh(ellipseTube(frame.halfWidth + 0.06, frame.halfHeight + 0.06, 0.22), glowMat);
    const swirl = createSwirlTexture(color);
    const surface = new THREE.Mesh(
      new THREE.CircleGeometry(1, 64).scale(frame.halfWidth, frame.halfHeight, 1),
      new THREE.MeshBasicMaterial({ map: swirl }),
    );
    surface.name = "PortalSurface";
    const dots = new THREE.InstancedMesh(
      new THREE.SphereGeometry(0.05, 8, 6),
      new THREE.MeshBasicMaterial({ color: 0xffffff }),
      DOTS_PER_RING,
    );
    dots.frustumCulled = false;
    group.add(ring, glow, surface, dots);
    this.host.scene.add(group);
    this.ownedObjects.push(group);

    const target = this.wantsLiveViews()
      ? new THREE.RenderTarget(Math.round(VIEW_RESOLUTION * (frame.halfWidth / frame.halfHeight)), VIEW_RESOLUTION, {
          depthBuffer: true,
        })
      : null;
    if (target) {
      target.texture.colorSpace = THREE.SRGBColorSpace;
      surface.material.map = target.texture;
      // WebGPURenderer render targets use a top-left origin on both backends, while mesh UVs
      // run bottom-up: flip V so the live view is not upside down.
      flipV(surface.geometry);
    }

    return {
      frame,
      partner: null,
      color,
      group,
      surface,
      swirl,
      target,
      camera: new PortalCamera(),
      dots,
      bounds: new THREE.Sphere(frame.position.clone(), Math.max(frame.halfWidth, frame.halfHeight) + 0.3),
    };
  }

  private wantsLiveViews(): boolean {
    return this.host.supportsAdvancedGpuEffects() && this.host.getGraphicsProfile() !== "performance";
  }

  private ensureRenderHook(): void {
    if (this.unsubscribeRender) return;
    const stopRendering = this.host.onBeforeRender(() => this.renderViews());
    const stopPrecompiling = this.host.addSceneViews(() => this.liveViews());
    this.unsubscribeRender = () => {
      stopRendering();
      stopPrecompiling();
    };
  }

  /** Every ring's view, whether or not the hero can see it yet. */
  private *liveViews(): Generator<{ target: THREE.RenderTarget; camera: THREE.Camera }> {
    for (const portal of this.portals) {
      if (portal.target && portal.partner) yield { target: portal.target, camera: portal.camera };
    }
  }

  private collectShadowLights(): void {
    this.shadowLights.length = 0;
    this.host.scene.traverse((object) => {
      if ((object as THREE.Light).isLight && (object as THREE.DirectionalLight).shadow && object.castShadow) {
        this.shadowLights.push(object as THREE.Light);
      }
    });
  }

  /** Render each visible ring's view of its partner's side into its surface texture. */
  private renderViews(): void {
    const live = this.portals.filter((p) => p.target && p.partner);
    if (live.length === 0) return;
    const mainCamera = this.host.camera;
    mainCamera.updateMatrixWorld();
    _m.multiplyMatrices(mainCamera.projectionMatrix, mainCamera.matrixWorldInverse);
    _frustum.setFromProjectionMatrix(_m, mainCamera.coordinateSystem);
    const eye = mainCamera.position;
    const renderer = this.host.renderer as RenderTargetRenderer;
    const coordinateSystem = mainCamera.coordinateSystem;

    const visible = live.filter(
      (p) =>
        eye.distanceTo(p.frame.position) < VIEW_RANGE &&
        signedDistance(eye, p.frame) > 0.02 &&
        _frustum.intersectsSphere(p.bounds),
    );
    if (visible.length === 0) return;

    // Hide ring surfaces so views never recurse, and reuse this frame's shadow maps.
    for (const p of this.portals) p.surface.visible = false;
    const shadows = this.shadowLights.map((light) => {
      const shadow = (light as THREE.DirectionalLight).shadow;
      const autoUpdate = shadow.autoUpdate;
      shadow.autoUpdate = false;
      return { shadow, autoUpdate };
    });
    for (const portal of visible) {
      const partner = portal.partner;
      if (!partner || !portal.target) continue;
      if (!aimPortalCamera(portal.camera, eye, portal.frame, partner.frame, 300, coordinateSystem)) continue;
      renderer.setRenderTarget(portal.target);
      renderer.render(this.host.scene, portal.camera);
    }
    renderer.setRenderTarget(null);
    for (const { shadow, autoUpdate } of shadows) shadow.autoUpdate = autoUpdate;
    for (const p of this.portals) p.surface.visible = true;
  }

  private updatePlayer(dt: number): void {
    this.playerCooldown = Math.max(0, this.playerCooldown - dt);
    if (!this.player.isActive || this.vehicles.isActive()) {
      this.hasPlayerPrev = false;
      return;
    }
    const center = this.player.position;
    if (!this.hasPlayerPrev) {
      this.playerPrev.copy(center);
      this.hasPlayerPrev = true;
      return;
    }
    if (this.playerCooldown <= 0) {
      for (const portal of this.portals) {
        if (!portal.partner) continue;
        // Probe the part of the body that leads into the ring: feet for floor rings, the
        // capsule centre for upright ones.
        const normal = portalNormal(portal.frame, _v3);
        const lead = Math.abs(normal.y) * this.player.feetOffset;
        const prevProbe = _v1.copy(this.playerPrev).addScaledVector(normal, -lead);
        const currProbe = _v2.copy(center).addScaledVector(normal, -lead);
        if (!crossedPortal(prevProbe, currProbe, portal.frame)) continue;
        this.warpPlayer(portal, portal.partner);
        break;
      }
    }
    this.playerPrev.copy(this.player.position);
  }

  private warpPlayer(src: Portal, dst: Portal): void {
    const center = transferPoint(this.player.position, src.frame, dst.frame, new THREE.Vector3());
    const lv = this.player.body.linvel();
    const velocity = this.exitVelocity(_v1.set(lv.x, lv.y, lv.z), src, dst);
    const facing = _v2.set(Math.sin(this.player.facingYaw), 0, Math.cos(this.player.facingYaw));
    const turned = transferDirection(facing, src.frame, dst.frame, _v3);
    const turn = yawDelta(facing, turned);
    this.player.portalWarp(center, velocity, turn);
    // Upright pairs (and floor/ceiling pairs) only turn the world about up, so the camera can
    // ride through rigidly; anything that tilts the world re-frames from scratch instead.
    const rotation = portalRotation(src.frame, dst.frame, _q1);
    if (_v3.set(0, 1, 0).applyQuaternion(rotation).y > 0.999) {
      this.camera.applyPortalTransfer((point) => transferPoint(point, src.frame, dst.frame, point), turn);
    } else {
      this.camera.applyPortalTurn(turn);
    }
    this.playerPrev.copy(center);
    this.playerCooldown = 0.1;
    this.warpCount++;
    this.playerWarpCount++;
    this.eventBus.emit("portal:warped", { position: center, player: true });
  }

  private warpBody(t: Traveller, src: Portal, dst: Portal): void {
    const position = transferPoint(t.curr, src.frame, dst.frame, new THREE.Vector3());
    const lv = t.body.linvel();
    const av = t.body.angvel();
    const velocity = this.exitVelocity(_v1.set(lv.x, lv.y, lv.z), src, dst);
    const spin = transferDirection(_v2.set(av.x, av.y, av.z), src.frame, dst.frame);
    const rotation = portalRotation(src.frame, dst.frame, _q1).multiply(t.currQuat);
    t.body.setTranslation(position, true);
    t.body.setRotation(rotation, true);
    t.body.setLinvel(velocity, true);
    t.body.setAngvel(spin, true);
    t.prev.copy(position);
    t.curr.copy(position);
    t.prevQuat.copy(rotation);
    t.currQuat.copy(rotation);
    t.cooldown = 0.05;
    this.warpCount++;
    this.eventBus.emit("portal:warped", { position, player: false });
  }

  /** Carry velocity across, capped, and make sure it leaves the exit ring. */
  private exitVelocity(velocity: THREE.Vector3, src: Portal, dst: Portal): THREE.Vector3 {
    const out = transferDirection(velocity, src.frame, dst.frame, velocity);
    if (out.length() > MAX_TRANSFER_SPEED) out.setLength(MAX_TRANSFER_SPEED);
    const normal = portalNormal(dst.frame, new THREE.Vector3());
    const along = out.dot(normal);
    if (along < MIN_EXIT_SPEED) out.addScaledVector(normal, MIN_EXIT_SPEED - along);
    return out;
  }

  private spawnBall(position: THREE.Vector3, radius: number, colorIndex: number, launched = false): Traveller {
    const mesh = new THREE.Mesh(
      new THREE.SphereGeometry(radius, 24, 18),
      this.ballMaterials[colorIndex % this.ballMaterials.length],
    );
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.position.copy(position);
    this.host.scene.add(mesh);
    const body = this.physicsWorld.world.createRigidBody(
      RAPIER.RigidBodyDesc.dynamic()
        .setTranslation(position.x, position.y, position.z)
        .setLinearDamping(launched ? 0.5 : 0.2)
        .setAngularDamping(0.4)
        .setCcdEnabled(true),
    );
    body.userData = { kind: "showcase-prop", name: "PortalBall" };
    this.physicsWorld.world.createCollider(
      RAPIER.ColliderDesc.ball(radius)
        .setRestitution(0.35)
        .setFriction(0.6)
        .setDensity(launched ? 2 : 0.6)
        .setCollisionGroups(COLLISION_GROUP_WORLD),
      body,
    );
    const traveller: Traveller = {
      body,
      mesh,
      prev: position.clone(),
      curr: position.clone(),
      prevQuat: new THREE.Quaternion(),
      currQuat: new THREE.Quaternion(),
      cooldown: 0,
      age: 0,
      launched,
    };
    this.travellers.push(traveller);
    return traveller;
  }

  private buildLauncher(base: THREE.Vector3): void {
    // A chunky toy cannon aimed straight into the doorway ring.
    const group = new THREE.Group();
    group.name = "PortalLauncher";
    group.position.copy(base);
    const bodyMat = createToyMaterial(TOY_PALETTE.grape, { roughness: 0.3 });
    const trimMat = createToyMaterial(TOY_PALETTE.sunny, { roughness: 0.3 });
    const pedestal = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.7, 0.5, 24), bodyMat);
    pedestal.position.y = 0.25;
    const barrel = new THREE.Group();
    barrel.position.y = 0.75;
    barrel.rotation.x = -0.12;
    const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.38, 1.2, 24).rotateX(Math.PI / 2), bodyMat);
    tube.position.z = -0.2;
    const muzzle = new THREE.Mesh(new THREE.TorusGeometry(0.33, 0.07, 10, 24), trimMat);
    muzzle.position.z = -0.8;
    barrel.add(tube, muzzle);
    group.add(pedestal, barrel);
    group.traverse((child) => {
      if (child instanceof THREE.Mesh) child.castShadow = true;
    });
    this.host.scene.add(group);
    this.ownedObjects.push(group);

    const body = this.physicsWorld.world.createRigidBody(
      RAPIER.RigidBodyDesc.fixed().setTranslation(base.x, base.y + 0.5, base.z),
    );
    this.physicsWorld.world.createCollider(
      RAPIER.ColliderDesc.cuboid(0.6, 0.5, 0.6).setCollisionGroups(COLLISION_GROUP_WORLD),
      body,
    );
    this.staticBodies.push(body);
    this.launcher = {
      position: new THREE.Vector3(base.x, base.y + 0.8, base.z - 1.1),
      velocity: new THREE.Vector3(0, 1.6, -6.5),
      barrel,
    };
  }

  private updateLauncher(dt: number): void {
    const launcher = this.launcher;
    if (!launcher) return;
    this.launchTimer -= dt;
    // Recoil the barrel back to rest.
    launcher.barrel.position.z = THREE.MathUtils.damp(launcher.barrel.position.z, 0, 10, dt);
    if (this.launchTimer > 0) return;
    this.launchTimer = LAUNCH_INTERVAL;

    const launched = this.travellers.filter((t) => t.launched);
    let ball: Traveller;
    if (launched.length < LAUNCHED_BALLS) {
      ball = this.spawnBall(launcher.position, 0.3, launched.length + 1, true);
    } else {
      ball = launched.reduce((oldest, t) => (t.age > oldest.age ? t : oldest));
      if (ball.age < LAUNCHED_LIFETIME) return;
    }
    ball.body.setTranslation(launcher.position, true);
    ball.body.setLinvel(launcher.velocity, true);
    ball.body.setAngvel({ x: -8, y: 0, z: 0 }, true);
    ball.prev.copy(launcher.position);
    ball.curr.copy(launcher.position);
    ball.age = 0;
    ball.cooldown = 0;
    launcher.barrel.position.z = 0.25;
    this.eventBus.emit("portal:launched", { position: launcher.position });
  }

  private clear(): void {
    this.unsubscribeRender?.();
    this.unsubscribeRender = null;
    for (const t of this.travellers) {
      this.physicsWorld.removeBody(t.body);
      t.mesh.removeFromParent();
      t.mesh.geometry.dispose();
    }
    this.travellers = [];
    for (const body of this.staticBodies) this.physicsWorld.removeBody(body);
    this.staticBodies.length = 0;
    for (const portal of this.portals) {
      portal.target?.dispose();
      portal.swirl.dispose();
    }
    for (const object of this.ownedObjects) {
      object.removeFromParent();
      object.traverse((child) => {
        if (child instanceof THREE.Mesh) {
          child.geometry.dispose();
          const material = child.material as THREE.Material;
          if (!this.ballMaterials.includes(material as THREE.MeshStandardMaterial)) material.dispose();
        }
      });
    }
    this.ownedObjects.length = 0;
    this.portals = [];
    this.launcher = null;
    this.hasPlayerPrev = false;
    this.shadowLights.length = 0;
  }
}
