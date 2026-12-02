import type { PlayerController } from "@character/PlayerController";
import { COLLISION_GROUP_INTERACTABLE, COLLISION_GROUP_WORLD } from "@core/constants";
import RAPIER from "@dimforge/rapier3d";
import { createToyMaterial, TOY_PALETTE } from "@level/style/toyStyle";
import type { PhysicsWorld } from "@physics/PhysicsWorld";
import * as THREE from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import type { IInteractable, InteractionAccess, InteractionSpec } from "../Interactable";

const _doorRV3 = new RAPIER.Vector3(0, 0, 0);
const _doorRQuat = new RAPIER.Quaternion(0, 0, 0, 1);

const DOOR_WIDTH = 1.5;
const DOOR_HEIGHT = 2.5;
const DOOR_THICKNESS = 0.16;
const FRAME_POST = 0.24;
/** Swing spring: slightly under-damped so the door bounces against its stop like a toy. */
const SWING_STIFFNESS = 140;
const SWING_DAMPING = 13;

interface DoorOptions {
  interactionMode?: "press" | "hold";
  holdDuration?: number;
  unlockCondition?: () => boolean;
  lockedReason?: string;
}

/**
 * Sample interactable: a chunky toy door in a frame that swings open away from the player
 * on a bouncy spring and glows while focused.
 */
export class Door implements IInteractable {
  readonly id: string;
  get label(): string {
    return this.isOpen ? "Close Door" : "Open Door";
  }
  readonly position: THREE.Vector3;
  readonly collider: RAPIER.Collider;

  private mesh: THREE.Group;
  private frame: THREE.Group;
  private pivot: THREE.Object3D;
  private scene: THREE.Scene;
  private sensorBody: RAPIER.RigidBody;
  private doorBody: RAPIER.RigidBody;
  private doorCollider: RAPIER.Collider;
  private physicsWorld: PhysicsWorld;
  private isOpen = false;
  private readonly closedRotation = 0;
  private readonly openRotationMagnitude = Math.PI / 2;
  private currentRotation = 0;
  private rotationVelocity = 0;
  private targetRotation = 0;
  private readonly materials: THREE.MeshStandardMaterial[];
  private readonly panelMaterial: THREE.MeshStandardMaterial;
  private worldPos = new THREE.Vector3();
  private worldQuat = new THREE.Quaternion();
  private playerLocal = new THREE.Vector3();
  private interactionMode: "press" | "hold";
  private holdDuration: number;
  private unlockCondition?: () => boolean;
  private lockedReason: string;

  constructor(
    id: string,
    position: THREE.Vector3,
    scene: THREE.Scene,
    physicsWorld: PhysicsWorld,
    options?: DoorOptions,
  ) {
    this.id = id;
    this.position = position.clone().add(new THREE.Vector3(0, 1.25, 0));
    this.interactionMode = options?.interactionMode ?? "press";
    this.holdDuration = Math.max(options?.holdDuration ?? 0.85, 0.05);
    this.unlockCondition = options?.unlockCondition;
    this.lockedReason = options?.lockedReason ?? "The door is locked";

    this.panelMaterial = createToyMaterial(TOY_PALETTE.sky, { roughness: 0.36 });
    const insetMaterial = createToyMaterial(0x7cc2ff, { roughness: 0.4 });
    const frameMaterial = createToyMaterial(TOY_PALETTE.white, { roughness: 0.4 });
    const knobMaterial = createToyMaterial(TOY_PALETTE.sunny, { roughness: 0.25 });
    const windowMaterial = createToyMaterial(0xcff3ff, {
      roughness: 0.08,
      emissive: 0x9fe6ff,
      emissiveIntensity: 0.35,
    });
    this.materials = [this.panelMaterial, insetMaterial, frameMaterial, knobMaterial, windowMaterial];

    this.pivot = new THREE.Object3D();
    this.pivot.position.set(position.x - DOOR_WIDTH / 2, position.y, position.z); // hinge axis
    this.scene = scene;
    scene.add(this.pivot);

    this.mesh = this.buildLeaf(insetMaterial, knobMaterial, windowMaterial);
    this.mesh.position.set(DOOR_WIDTH / 2, DOOR_HEIGHT / 2, 0); // offset from hinge pivot
    this.mesh.name = `Door_${id}`;
    this.pivot.add(this.mesh);

    this.frame = this.buildFrame(frameMaterial);
    this.frame.position.copy(position);
    scene.add(this.frame);

    // Create sensor collider for proximity detection
    const bodyDesc = RAPIER.RigidBodyDesc.fixed().setTranslation(position.x, position.y + 1.25, position.z);
    this.sensorBody = physicsWorld.world.createRigidBody(bodyDesc);
    const colliderDesc = RAPIER.ColliderDesc.cuboid(1.0, 1.5, 0.5)
      .setSensor(true)
      .setCollisionGroups(COLLISION_GROUP_INTERACTABLE);
    this.collider = physicsWorld.world.createCollider(colliderDesc, this.sensorBody);
    // Solid frame posts (the lintel is above head height, so it needs no collider).
    const postHalfHeight = (DOOR_HEIGHT + FRAME_POST) / 2;
    for (const side of [-1, 1]) {
      physicsWorld.world.createCollider(
        RAPIER.ColliderDesc.cuboid(FRAME_POST / 2, postHalfHeight, FRAME_POST / 2)
          .setTranslation(side * (DOOR_WIDTH / 2 + FRAME_POST / 2), postHalfHeight - 1.25, 0)
          .setCollisionGroups(COLLISION_GROUP_WORLD),
        this.sensorBody,
      );
    }

    // Solid kinematic panel collider so player cannot walk through closed door.
    const doorBodyDesc = RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(
      position.x,
      position.y + 1.25,
      position.z,
    );
    this.doorBody = physicsWorld.world.createRigidBody(doorBodyDesc);
    const doorColliderDesc = RAPIER.ColliderDesc.cuboid(0.75, 1.25, 0.08)
      .setCollisionGroups(COLLISION_GROUP_WORLD)
      .setFriction(0.8);
    this.doorCollider = physicsWorld.world.createCollider(doorColliderDesc, this.doorBody);
    this.physicsWorld = physicsWorld;
  }

  getInteractionSpec(): InteractionSpec {
    if (this.interactionMode === "hold") {
      return { mode: "hold", holdDuration: this.holdDuration };
    }
    return { mode: "press" };
  }

  canInteract(player: PlayerController): InteractionAccess {
    if (!player.isGrounded) {
      return { allowed: false, reason: "Must be grounded" };
    }
    if (this.unlockCondition && !this.unlockCondition()) {
      return {
        allowed: false,
        reason: this.lockedReason,
      };
    }
    return { allowed: true };
  }

  getIgnoredColliderHandles(): number[] {
    return [this.collider.handle, this.doorCollider.handle];
  }

  private buildLeaf(
    insetMaterial: THREE.Material,
    knobMaterial: THREE.Material,
    windowMaterial: THREE.Material,
  ): THREE.Group {
    const leaf = new THREE.Group();
    const panel = new THREE.Mesh(
      new RoundedBoxGeometry(DOOR_WIDTH - 0.04, DOOR_HEIGHT - 0.04, DOOR_THICKNESS, 3, 0.07),
      this.panelMaterial,
    );
    leaf.add(panel);

    // Raised lower panel and a porthole window on both faces.
    const insetGeometry = new RoundedBoxGeometry(DOOR_WIDTH - 0.5, 0.9, 0.06, 2, 0.04);
    const ringGeometry = new THREE.TorusGeometry(0.3, 0.06, 10, 28);
    const glassGeometry = new THREE.CircleGeometry(0.3, 28);
    const knobGeometry = new THREE.SphereGeometry(0.09, 16, 12);
    for (const face of [-1, 1]) {
      const z = face * (DOOR_THICKNESS / 2 + 0.02);
      const inset = new THREE.Mesh(insetGeometry, insetMaterial);
      inset.position.set(0, -0.55, z);
      const ring = new THREE.Mesh(ringGeometry, knobMaterial);
      ring.position.set(0, 0.55, z);
      const glass = new THREE.Mesh(glassGeometry, windowMaterial);
      glass.position.set(0, 0.55, z + face * 0.005);
      if (face < 0) glass.rotation.y = Math.PI;
      const knob = new THREE.Mesh(knobGeometry, knobMaterial);
      knob.position.set(DOOR_WIDTH / 2 - 0.22, -0.05, face * (DOOR_THICKNESS / 2 + 0.08));
      leaf.add(inset, ring, glass, knob);
    }
    leaf.traverse((child) => {
      if (child instanceof THREE.Mesh) {
        child.castShadow = true;
        child.receiveShadow = true;
      }
    });
    return leaf;
  }

  private buildFrame(material: THREE.Material): THREE.Group {
    const frame = new THREE.Group();
    frame.name = `DoorFrame_${this.id}`;
    const postHeight = DOOR_HEIGHT + FRAME_POST;
    const postGeometry = new RoundedBoxGeometry(FRAME_POST, postHeight, FRAME_POST + 0.06, 3, 0.06);
    for (const side of [-1, 1]) {
      const post = new THREE.Mesh(postGeometry, material);
      post.position.set(side * (DOOR_WIDTH / 2 + FRAME_POST / 2), postHeight / 2, 0);
      frame.add(post);
    }
    const lintel = new THREE.Mesh(
      new RoundedBoxGeometry(DOOR_WIDTH + FRAME_POST * 2 + 0.12, FRAME_POST, FRAME_POST + 0.1, 3, 0.07),
      material,
    );
    lintel.position.set(0, DOOR_HEIGHT + FRAME_POST / 2, 0);
    frame.add(lintel);
    frame.traverse((child) => {
      if (child instanceof THREE.Mesh) {
        child.castShadow = true;
        child.receiveShadow = true;
      }
    });
    return frame;
  }

  update(dt: number): void {
    // Semi-implicit Euler spring, sub-stepped so long frames stay stable.
    const steps = Math.max(1, Math.ceil(dt / (1 / 120)));
    const h = dt / steps;
    for (let i = 0; i < steps; i++) {
      const accel =
        SWING_STIFFNESS * (this.targetRotation - this.currentRotation) - SWING_DAMPING * this.rotationVelocity;
      this.rotationVelocity += accel * h;
      this.currentRotation += this.rotationVelocity * h;
    }
    this.pivot.rotation.y = this.currentRotation;

    // Keep physics collider aligned with animated door mesh.
    this.mesh.updateWorldMatrix(true, false);
    this.mesh.getWorldPosition(this.worldPos);
    this.mesh.getWorldQuaternion(this.worldQuat);
    _doorRV3.x = this.worldPos.x;
    _doorRV3.y = this.worldPos.y;
    _doorRV3.z = this.worldPos.z;
    this.doorBody.setNextKinematicTranslation(_doorRV3);
    _doorRQuat.x = this.worldQuat.x;
    _doorRQuat.y = this.worldQuat.y;
    _doorRQuat.z = this.worldQuat.z;
    _doorRQuat.w = this.worldQuat.w;
    this.doorBody.setNextKinematicRotation(_doorRQuat);
  }

  onFocus(): void {
    this.panelMaterial.emissive.setHex(TOY_PALETTE.sunny);
    this.panelMaterial.emissiveIntensity = 0.28;
  }

  onBlur(): void {
    this.panelMaterial.emissive.setHex(0x000000);
    this.panelMaterial.emissiveIntensity = 1;
  }

  interact(player: PlayerController): void {
    this.isOpen = !this.isOpen;
    if (this.isOpen) {
      this.playerLocal.copy(player.position);
      this.pivot.worldToLocal(this.playerLocal);
      // Open away from player side: +Z side opens toward -Z and vice versa.
      const swingDir = this.playerLocal.z >= 0 ? 1 : -1;
      this.targetRotation = this.openRotationMagnitude * swingDir;
    } else {
      this.targetRotation = this.closedRotation;
    }
  }

  dispose(): void {
    this.scene.remove(this.pivot);
    this.scene.remove(this.frame);
    for (const root of [this.mesh, this.frame]) {
      root.traverse((child) => {
        if (child instanceof THREE.Mesh) child.geometry.dispose();
      });
    }
    for (const material of this.materials) material.dispose();
    this.physicsWorld.removeCollider(this.doorCollider);
    this.physicsWorld.removeCollider(this.collider);
    this.physicsWorld.removeBody(this.sensorBody);
    this.physicsWorld.removeBody(this.doorBody);
  }
}
