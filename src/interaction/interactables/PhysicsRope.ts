import type { PlayerController } from "@character/PlayerController";
import { COLLISION_GROUP_INTERACTABLE, ROPE_GRIP_ABOVE_CENTER } from "@core/constants";
import type { InputState } from "@core/types";
import RAPIER from "@dimforge/rapier3d";
import type { PhysicsWorld } from "@physics/PhysicsWorld";
import * as THREE from "three";
import type { IInteractable, InteractionAccess, InteractionSpec } from "../Interactable";
import { type PendulumState, stepPendulum, VerletRope } from "./ropeSim";

const ROPE_LENGTH = 4.95;
const ROPE_NODES = 15;
const ROPE_RADIUS = 0.06;
const GRIP_ABOVE_CENTER = ROPE_GRIP_ABOVE_CENTER;
/** How far above the hands the rope may be and still be caught. */
const GRAB_REACH = 0.7;
/** Shortest grip distance from the anchor the hero can climb to. */
const MIN_GRIP = 1.0;
const CLIMB_SPEED = 1.6;
/** The hero is lifted this much off the ground on grabbing, eased over GRAB_LIFT_TIME. */
const GRAB_LIFT = 0.3;
const GRAB_LIFT_TIME = 0.18;
const JUMP_OFF_UP = 5.2;
const JUMP_OFF_CARRY = 1.15;
const JUMP_OFF_MIN_FORWARD = 3;
const TUBE_RINGS = 56;
const TUBE_SIDES = 8;

const _rv = new RAPIER.Vector3(0, 0, 0);
const _pump = new THREE.Vector3();
const _body = new THREE.Vector3();
const _target = new THREE.Vector3();
const _launch = new THREE.Vector3();
const _tangent = new THREE.Vector3();
const _normal = new THREE.Vector3();
const _binormal = new THREE.Vector3();
const _point = new THREE.Vector3();
const _ringOffset = new THREE.Vector3();

/** A twisted two-tone braid that repeats every 0.25 m along the rope. */
function createRopeTexture(): THREE.CanvasTexture {
  const size = 64;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    ctx.fillStyle = "#e0a96d";
    ctx.fillRect(0, 0, size, size);
    ctx.strokeStyle = "#b47640";
    ctx.lineWidth = 9;
    for (let i = -2; i < 4; i++) {
      ctx.beginPath();
      ctx.moveTo(i * 24, 0);
      ctx.lineTo(i * 24 + size, size);
      ctx.stroke();
    }
    ctx.strokeStyle = "rgba(255, 236, 205, 0.55)";
    ctx.lineWidth = 3;
    for (let i = -2; i < 4; i++) {
      ctx.beginPath();
      ctx.moveTo(i * 24 + 9, 0);
      ctx.lineTo(i * 24 + 9 + size, size);
      ctx.stroke();
    }
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

/**
 * Swing rope. Grab it (interact) from below or mid-air, push the stick to pump the swing
 * (camera-relative), hold sprint with forward/back to climb, jump to launch off with the
 * swing's momentum, crouch to drop.
 *
 * The hero rides a pendulum computed in ropeSim (no rope mass to drag on), and the rope you
 * see is a Verlet chain drawn as a braided tube, pinned to the hands while held.
 */
export class PhysicsRope implements IInteractable {
  readonly id: string;
  readonly position: THREE.Vector3;
  readonly collider: RAPIER.Collider;

  private readonly root = new THREE.Group();
  private readonly sensorBody: RAPIER.RigidBody;
  private readonly rope: VerletRope;
  private readonly renderPrev: THREE.Vector3[];
  private readonly renderCurr: THREE.Vector3[];
  private readonly renderPoints: THREE.Vector3[];
  private readonly curve: THREE.CatmullRomCurve3;
  private readonly tubeGeometry: THREE.BufferGeometry;
  private readonly ropeMaterial: THREE.MeshStandardMaterial;
  private readonly ropeTexture: THREE.CanvasTexture;
  private readonly knot: THREE.Mesh;
  private readonly mount: THREE.Mesh;

  private attachedPlayer: PlayerController | null = null;
  private readonly swing: PendulumState = { grip: new THREE.Vector3(), velocity: new THREE.Vector3() };
  private gripLength = ROPE_LENGTH;
  private targetGripLength = ROPE_LENGTH;
  private liftTimer = 0;

  get label(): string {
    return "Grab Rope";
  }

  constructor(
    id: string,
    private readonly anchor: THREE.Vector3,
    private readonly scene: THREE.Scene,
    private readonly physicsWorld: PhysicsWorld,
    private readonly player: PlayerController,
  ) {
    this.id = id;
    this.position = anchor.clone().setY(anchor.y - ROPE_LENGTH);
    this.rope = new VerletRope(anchor.clone(), ROPE_LENGTH, ROPE_NODES);
    this.renderPrev = this.rope.positions.map((p) => p.clone());
    this.renderCurr = this.rope.positions.map((p) => p.clone());
    this.renderPoints = this.rope.positions.map((p) => p.clone());
    this.curve = new THREE.CatmullRomCurve3(this.renderPoints, false, "centripetal");

    this.root.name = `PhysicsRope_${id}`;
    this.scene.add(this.root);

    this.ropeTexture = createRopeTexture();
    this.ropeMaterial = new THREE.MeshStandardMaterial({
      map: this.ropeTexture,
      roughness: 0.82,
      metalness: 0,
      emissive: 0x000000,
    });
    this.tubeGeometry = this.createTubeGeometry();
    const tube = new THREE.Mesh(this.tubeGeometry, this.ropeMaterial);
    tube.name = `${this.root.name}_tube`;
    tube.castShadow = true;
    tube.frustumCulled = false;
    this.root.add(tube);

    // A chunky knot at the end and a bolted mount at the top.
    this.knot = new THREE.Mesh(new THREE.SphereGeometry(ROPE_RADIUS * 2.3, 16, 12), this.ropeMaterial);
    this.knot.castShadow = true;
    this.root.add(this.knot);
    this.mount = new THREE.Mesh(
      new THREE.CylinderGeometry(0.2, 0.26, 0.16, 20),
      new THREE.MeshStandardMaterial({ color: 0x5d6d8e, roughness: 0.45, metalness: 0.6 }),
    );
    this.mount.position.copy(anchor).setY(anchor.y + 0.06);
    this.mount.castShadow = true;
    this.root.add(this.mount);

    // Interaction sensor around the rope; it follows the rope's midpoint.
    this.sensorBody = physicsWorld.world.createRigidBody(
      RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(anchor.x, anchor.y - ROPE_LENGTH * 0.5, anchor.z),
    );
    this.collider = physicsWorld.world.createCollider(
      RAPIER.ColliderDesc.cuboid(1.65, ROPE_LENGTH * 0.5 + 0.4, 1.65)
        .setSensor(true)
        .setCollisionGroups(COLLISION_GROUP_INTERACTABLE),
      this.sensorBody,
    );
    this.writeTube(this.renderPoints);
  }

  getInteractionSpec(): InteractionSpec {
    return { mode: "press" };
  }

  canInteract(player: PlayerController): InteractionAccess {
    if (this.attachedPlayer === player) {
      return { allowed: false, reason: "Move to swing · Sprint+W/S climb · Jump to launch" };
    }
    _body.copy(player.position).setY(player.position.y + GRIP_ABOVE_CENTER);
    const reach = this.nearestGripLength(_body);
    return reach === null ? { allowed: false, reason: "Get under the rope" } : { allowed: true };
  }

  getIgnoredColliderHandles(): number[] {
    return [this.collider.handle];
  }

  /** Fixed step, before the physics step: drive the swing, then the rope. */
  update(dt: number): void {
    for (let i = 0; i < ROPE_NODES; i++) this.renderPrev[i].copy(this.rope.positions[i]);

    const player = this.attachedPlayer;
    if (player) {
      this.updateSwing(player, dt);
    } else {
      this.rope.step(dt, 9.81, 1.4);
    }

    for (let i = 0; i < ROPE_NODES; i++) this.renderCurr[i].copy(this.rope.positions[i]);
    const tail = this.rope.positions[ROPE_NODES - 1];
    _rv.x = (this.anchor.x + tail.x) * 0.5;
    _rv.y = (this.anchor.y + tail.y) * 0.5;
    _rv.z = (this.anchor.z + tail.z) * 0.5;
    this.sensorBody.setNextKinematicTranslation(_rv);

    // Interaction point: where on the rope the hero would catch it.
    if (player) {
      this.position.copy(this.swing.grip);
    } else {
      this.position.copy(this.closestNode(this.player.position));
    }
  }

  renderUpdate(alpha: number): void {
    for (let i = 0; i < ROPE_NODES; i++) {
      this.renderPoints[i].lerpVectors(this.renderPrev[i], this.renderCurr[i], alpha);
    }
    this.writeTube(this.renderPoints);
    this.knot.position.copy(this.renderPoints[ROPE_NODES - 1]);
  }

  onFocus(): void {
    this.ropeMaterial.emissive.setHex(0x3a2208);
  }

  onBlur(): void {
    if (!this.attachedPlayer) this.ropeMaterial.emissive.setHex(0x000000);
  }

  interact(player: PlayerController): void {
    if (this.attachedPlayer === player) return;
    _body.copy(player.position).setY(player.position.y + GRIP_ABOVE_CENTER);
    const reach = this.nearestGripLength(_body);
    if (reach === null) return;

    this.attachedPlayer = player;
    const v = player.body.linvel();
    // Catch the rope where the hands are; a grounded grab lifts the hero off the floor.
    this.gripLength = THREE.MathUtils.clamp(reach, MIN_GRIP, ROPE_LENGTH);
    this.targetGripLength = Math.max(MIN_GRIP, this.gripLength - (player.isGrounded ? GRAB_LIFT : 0));
    this.liftTimer = GRAB_LIFT_TIME;
    this.swing.grip.copy(this.anchor).add(_target.subVectors(_body, this.anchor).setLength(this.gripLength));
    this.swing.velocity.set(v.x, Math.min(v.y, 0) * 0.3, v.z).multiplyScalar(0.8);
    player.attachToRope();
    this.ropeMaterial.emissive.setHex(0x2a1806);
  }

  dispose(): void {
    this.release(false);
    this.scene.remove(this.root);
    this.tubeGeometry.dispose();
    this.knot.geometry.dispose();
    this.mount.geometry.dispose();
    (this.mount.material as THREE.Material).dispose();
    this.ropeMaterial.dispose();
    this.ropeTexture.dispose();
    this.physicsWorld.removeBody(this.sensorBody);
  }

  private updateSwing(player: PlayerController, dt: number): void {
    const input = player.lastInputSnapshot;
    if (input?.jumpPressed) {
      this.release(true);
      this.rope.step(dt, 9.81, 1.4);
      return;
    }
    if (input?.crouchPressed) {
      this.release(false);
      this.rope.step(dt, 9.81, 1.4);
      return;
    }

    // Start from where the hero actually is, so walls and floors that stopped them win.
    const t = player.body.translation();
    this.swing.grip.set(t.x, t.y + GRIP_ABOVE_CENTER, t.z);

    const climb = input && input.sprint ? (input.forward ? 1 : 0) - (input.backward ? 1 : 0) : 0;
    if (climb !== 0) {
      this.targetGripLength = THREE.MathUtils.clamp(
        this.targetGripLength - climb * CLIMB_SPEED * dt,
        MIN_GRIP,
        ROPE_LENGTH,
      );
    }
    const ease = this.liftTimer > 0 ? Math.min(1, dt / this.liftTimer) : 1;
    this.liftTimer = Math.max(0, this.liftTimer - dt);
    this.gripLength += (this.targetGripLength - this.gripLength) * ease;

    this.pumpDirection(player, climb !== 0 ? null : input, _pump);
    stepPendulum(this.swing, this.anchor, this.gripLength, _pump, dt);

    // Drive the capsule so it lands on the new grip this step.
    _target.copy(this.swing.grip).setY(this.swing.grip.y - GRIP_ABOVE_CENTER);
    _rv.x = (_target.x - t.x) / dt;
    _rv.y = (_target.y - t.y) / dt;
    _rv.z = (_target.z - t.z) / dt;
    player.body.setLinvel(_rv, true);

    this.rope.step(dt, 9.81, 1.4, this.gripLength / this.rope.segmentLength, this.swing.grip);
  }

  private pumpDirection(player: PlayerController, input: InputState | null, out: THREE.Vector3): void {
    out.set(0, 0, 0);
    if (!input || (input.moveX === 0 && input.moveY === 0)) return;
    out.copy(player.computeMovementDirection(input)).setY(0);
    if (out.lengthSq() > 1e-6) out.normalize();
  }

  /** Let go; a jump launches with the swing's momentum plus a hop. */
  private release(jumpOff: boolean): void {
    const player = this.attachedPlayer;
    if (!player) return;
    this.attachedPlayer = null;
    this.ropeMaterial.emissive.setHex(0x000000);
    player.body.setGravityScale(1, true);

    const v = this.swing.velocity;
    if (jumpOff) {
      _launch.set(v.x, 0, v.z).multiplyScalar(JUMP_OFF_CARRY);
      if (_launch.lengthSq() < JUMP_OFF_MIN_FORWARD * JUMP_OFF_MIN_FORWARD) {
        const forward = player.getCameraForward();
        _launch.set(forward.x, 0, forward.z).setLength(JUMP_OFF_MIN_FORWARD);
      }
      _launch.y = Math.max(v.y, 0) + JUMP_OFF_UP;
    } else {
      _launch.copy(v);
    }
    _rv.x = _launch.x;
    _rv.y = _launch.y;
    _rv.z = _launch.z;
    player.body.setLinvel(_rv, true);
    // The rope keeps the swing it had and settles on its own.
    this.rope.addVelocity(v, 1 / 60, Math.round(this.gripLength / this.rope.segmentLength));
    player.detachFromRope(jumpOff);
  }

  /** Distance along the rope from the anchor to where `hands` could catch it, or null if out of reach. */
  private nearestGripLength(hands: THREE.Vector3): number | null {
    const node = this.closestNode(hands);
    if (node.distanceTo(hands) > GRAB_REACH + 0.9) return null;
    const along = hands.distanceTo(this.anchor);
    if (along > ROPE_LENGTH + GRAB_REACH) return null;
    return Math.min(along, ROPE_LENGTH);
  }

  private closestNode(point: THREE.Vector3): THREE.Vector3 {
    let best = this.rope.positions[ROPE_NODES - 1];
    let bestDistance = Number.POSITIVE_INFINITY;
    for (const p of this.rope.positions) {
      const d = p.distanceToSquared(point);
      if (d < bestDistance) {
        bestDistance = d;
        best = p;
      }
    }
    return best;
  }

  private createTubeGeometry(): THREE.BufferGeometry {
    const geometry = new THREE.BufferGeometry();
    const vertexCount = (TUBE_RINGS + 1) * (TUBE_SIDES + 1);
    const positions = new THREE.BufferAttribute(new Float32Array(vertexCount * 3), 3);
    const normals = new THREE.BufferAttribute(new Float32Array(vertexCount * 3), 3);
    positions.setUsage(THREE.DynamicDrawUsage);
    normals.setUsage(THREE.DynamicDrawUsage);
    const uvs = new Float32Array(vertexCount * 2);
    const repeats = ROPE_LENGTH / 0.25;
    for (let r = 0; r <= TUBE_RINGS; r++) {
      for (let s = 0; s <= TUBE_SIDES; s++) {
        const k = (r * (TUBE_SIDES + 1) + s) * 2;
        uvs[k] = s / TUBE_SIDES;
        uvs[k + 1] = (r / TUBE_RINGS) * repeats;
      }
    }
    const indices: number[] = [];
    for (let r = 0; r < TUBE_RINGS; r++) {
      for (let s = 0; s < TUBE_SIDES; s++) {
        const a = r * (TUBE_SIDES + 1) + s;
        const b = a + TUBE_SIDES + 1;
        indices.push(a, b, a + 1, b, b + 1, a + 1);
      }
    }
    geometry.setAttribute("position", positions);
    geometry.setAttribute("normal", normals);
    geometry.setAttribute("uv", new THREE.BufferAttribute(uvs, 2));
    geometry.setIndex(indices);
    return geometry;
  }

  /** Rebuild the tube around the rope curve with parallel-transported frames (no twisting). */
  private writeTube(points: THREE.Vector3[]): void {
    this.curve.points = points;
    const positions = this.tubeGeometry.getAttribute("position") as THREE.BufferAttribute;
    const normals = this.tubeGeometry.getAttribute("normal") as THREE.BufferAttribute;
    this.curve.getTangent(0, _tangent);
    _normal.set(1, 0, 0);
    if (Math.abs(_tangent.x) > 0.9) _normal.set(0, 0, 1);
    _normal.addScaledVector(_tangent, -_normal.dot(_tangent)).normalize();
    for (let r = 0; r <= TUBE_RINGS; r++) {
      const u = r / TUBE_RINGS;
      this.curve.getPoint(u, _point);
      this.curve.getTangent(u, _tangent);
      // Parallel transport: strip the new tangent's component from the last normal.
      _normal.addScaledVector(_tangent, -_normal.dot(_tangent)).normalize();
      _binormal.crossVectors(_tangent, _normal);
      for (let s = 0; s <= TUBE_SIDES; s++) {
        const angle = (s / TUBE_SIDES) * Math.PI * 2;
        _ringOffset.copy(_normal).multiplyScalar(Math.cos(angle)).addScaledVector(_binormal, Math.sin(angle));
        const i = r * (TUBE_SIDES + 1) + s;
        normals.setXYZ(i, _ringOffset.x, _ringOffset.y, _ringOffset.z);
        positions.setXYZ(
          i,
          _point.x + _ringOffset.x * ROPE_RADIUS,
          _point.y + _ringOffset.y * ROPE_RADIUS,
          _point.z + _ringOffset.z * ROPE_RADIUS,
        );
      }
    }
    positions.needsUpdate = true;
    normals.needsUpdate = true;
  }
}
