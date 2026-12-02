import type { Disposable } from "@core/types";
import { volumePreservingScale } from "@juice/SquashStretch";
import type { AssetLoader } from "@level/AssetLoader";
import * as THREE from "three";
import type { AnimationProfile } from "./AnimationProfile";
import type { RobotFace } from "./robotFace";
import { buildRobotRig, type RobotRig } from "./robotRig";

/**
 * Model feet height relative to the body centre. The floating spring holds the body centre at
 * floatingDistance (capsuleRadius + floatHeight = 0.6) above the ground.
 */
export const FEET_OFFSET_Y = -0.6;

export class CharacterModel implements Disposable {
  readonly root: THREE.Object3D;
  readonly clips: Map<string, THREE.AnimationClip>;
  readonly handBone: THREE.Object3D | null;
  private readonly rig: RobotRig | null;
  private readonly baseRootY: number;
  private readonly baseScale: number;
  private visualLift = 0;
  private squashLift = 0;
  private readonly baseMaterialState = new Map<
    THREE.MeshStandardMaterial,
    { color: THREE.Color; emissive: THREE.Color; emissiveIntensity: number }
  >();
  private readonly damageTint = new THREE.Color(0xff6ea8);

  private constructor(
    root: THREE.Object3D,
    clips: Map<string, THREE.AnimationClip>,
    handBone: THREE.Object3D | null,
    baseRootY: number,
    rig: RobotRig | null,
  ) {
    this.root = root;
    this.rig = rig;
    this.clips = clips;
    this.handBone = handBone;
    this.baseRootY = baseRootY;
    this.baseScale = root.scale.y;
    this.captureBaseMaterialState();
  }

  static async load(profile: AnimationProfile, parent: THREE.Object3D, loader: AssetLoader): Promise<CharacterModel> {
    // 1. Load model GLB
    const modelGltf = await loader.load(profile.modelUrl);
    const root = modelGltf.scene as THREE.Group;
    root.name = "CharacterModel";

    // 2. Enable shadows + clone materials so each character has independent colors
    root.traverse((node) => {
      if (node instanceof THREE.Mesh) {
        node.castShadow = true;
        node.receiveShadow = true;
        // Clone materials to avoid sharing between character instances
        if (Array.isArray(node.material)) {
          node.material = node.material.map((m: THREE.Material) => m.clone());
        } else {
          node.material = node.material.clone();
        }
      }
    });

    // 2b. Styled profiles swap the drawn mannequin for their own body on the same skeleton.
    const rig = profile.appearance === "robot" ? buildRobotRig(root) : null;

    // 3. Scale model to match capsule height
    const box = new THREE.Box3().setFromObject(root);
    const modelHeight = box.max.y - box.min.y;
    if (modelHeight > 0) {
      const capsuleHeight = 1.3; // 2 * (0.35 + 0.3)
      const scale = capsuleHeight / modelHeight;
      root.scale.setScalar(scale);
    }

    // 4. Offset model so feet align with capsule bottom
    const scaledBox = new THREE.Box3().setFromObject(root);
    // Mesh group is positioned at body center; model feet should be at ground level.
    root.position.y = FEET_OFFSET_Y - scaledBox.min.y;

    // 5. Attach to parent, hide capsule
    parent.add(root);
    const capsule = parent.getObjectByName("PlayerCapsule");
    if (capsule) capsule.visible = false;

    // 6. Collect clips from all animation URLs (clone to avoid cache mutation)
    const clips = new Map<string, THREE.AnimationClip>();
    for (const clip of modelGltf.animations ?? []) {
      if (!clips.has(clip.name)) {
        clips.set(clip.name, clip.clone());
      }
    }
    for (const url of profile.animationUrls) {
      if (url === profile.modelUrl) continue;
      try {
        const animGltf = await loader.load(url);
        for (const clip of animGltf.animations ?? []) {
          if (!clips.has(clip.name)) {
            clips.set(clip.name, clip.clone());
          }
        }
      } catch (err) {
        console.warn(`[CharacterModel] Failed to load animation GLB: ${url}`, err);
      }
    }

    // 7. Strip root motion (X/Y/Z) from all clips — physics drives all movement
    const rootBoneName = CharacterModel.findRootBoneName(root);
    for (const clip of clips.values()) {
      CharacterModel.stripRootMotion(clip, rootBoneName);
      // Constant unit-scale tracks only cost CPU, and would reset bone scales a style applies.
      CharacterModel.stripUnitScaleTracks(clip);
      rig?.adaptClip(clip);
    }

    // Diagnostic: verify track targets match skeleton bones
    const boneNames: string[] = [];
    root.traverse((n) => {
      if ((n as THREE.Bone).isBone) boneNames.push(n.name);
    });
    const trackBoneNames = new Set<string>();
    for (const clip of clips.values()) {
      for (const track of clip.tracks) {
        trackBoneNames.add(track.name.split(".")[0]);
      }
    }
    const missing = [...trackBoneNames].filter((n) => !boneNames.includes(n));
    if (missing.length > 0) {
      console.warn("[CharacterModel] Track targets NOT found in skeleton:", missing);
    }
    console.debug(
      `[CharacterModel] Loaded: ${clips.size} clips, ${boneNames.length} bones, ${trackBoneNames.size} track targets, ${missing.length} missing`,
    );

    // Verify SkinnedMesh is properly bound to skeleton
    root.traverse((n) => {
      if ((n as THREE.SkinnedMesh).isSkinnedMesh) {
        const sm = n as THREE.SkinnedMesh;
        console.debug(
          `[CharacterModel] SkinnedMesh "${sm.name}": skeleton has ${sm.skeleton?.bones?.length ?? 0} bones, bound=${sm.skeleton?.bones?.[0]?.parent ? "yes" : "no"}`,
        );
      }
    });

    // Find right hand bone for grab/carry attachment
    let handBone: THREE.Object3D | null = null;
    root.traverse((n) => {
      if (!handBone && (n as THREE.Bone).isBone && n.name === "hand_r") {
        handBone = n;
      }
    });

    return new CharacterModel(root, clips, handBone, root.position.y, rig);
  }

  /** The styled character's face, if it has one. */
  get face(): RobotFace | null {
    return this.rig?.face ?? null;
  }

  /** Advance the model's own secondary motion (face, wind-up key). `speed` is planar m/s. */
  update(dt: number, speed: number): void {
    this.rig?.update(dt, speed);
  }

  /** Get the right hand bone's world position (for grab/carry attachment). */
  getHandWorldPosition(target: THREE.Vector3): THREE.Vector3 {
    if (this.handBone) {
      this.handBone.updateWorldMatrix(true, false);
      this.handBone.getWorldPosition(target);
    }
    return target;
  }

  /** Get the right hand bone's world transform (for carry sockets / release positions). */
  getHandWorldTransform(positionTarget: THREE.Vector3, rotationTarget: THREE.Quaternion): boolean {
    if (!this.handBone) return false;
    this.handBone.updateWorldMatrix(true, false);
    this.handBone.getWorldPosition(positionTarget);
    this.handBone.getWorldQuaternion(rotationTarget);
    return true;
  }

  /** Raise/lower the rendered character without moving the physics body. */
  setVisualLift(offsetY: number): void {
    this.visualLift = offsetY;
    this.root.position.y = this.baseRootY + this.visualLift + this.squashLift;
  }

  /**
   * Volume-preserving squash (negative) or stretch (positive), pivoting on the feet so they
   * stay planted. 0 restores the loaded proportions.
   */
  setSquashStretch(amount: number): void {
    const { xz, y } = volumePreservingScale(amount);
    this.root.scale.set(this.baseScale * xz, this.baseScale * y, this.baseScale * xz);
    // Feet sit at (FEET_OFFSET_Y - baseRootY) below the root origin; keep them there.
    this.squashLift = (FEET_OFFSET_Y - this.baseRootY) * (1 - y);
    this.root.position.y = this.baseRootY + this.visualLift + this.squashLift;
  }

  /** Bank sideways by `angle` (radians about the facing axis), pivoting on the feet. */
  setLean(angle: number): void {
    this.root.rotation.z = angle;
    // Feet sit (FEET_OFFSET_Y - baseRootY) from the root origin; slide the root so they stay put.
    this.root.position.x = (FEET_OFFSET_Y - this.baseRootY) * Math.sin(angle);
  }

  /** Shift the model back along its facing (m), e.g. to hang behind a rope it is holding. */
  setHangBack(distance: number): void {
    this.root.position.z = -distance;
  }

  setDamagePulse(weight: number): void {
    const clamped = Math.max(0, Math.min(1, weight));
    for (const [material, base] of this.baseMaterialState.entries()) {
      material.color.copy(base.color).lerp(this.damageTint, clamped * 0.16);
      material.emissive.copy(base.emissive).lerp(this.damageTint, clamped * 0.82);
      material.emissiveIntensity = base.emissiveIntensity + clamped * 0.95;
    }
  }

  /** Reset all materials to a neutral mannequin color (for profiles without an `appearance`). */
  neutralize(): void {
    const neutral = new THREE.Color(0xccbbaa);
    this.root.traverse((node) => {
      if (node instanceof THREE.Mesh) {
        const materials = Array.isArray(node.material) ? node.material : [node.material];
        for (const mat of materials) {
          if (mat instanceof THREE.MeshStandardMaterial) {
            mat.color.copy(neutral);
            mat.emissive.setScalar(0);
            mat.emissiveIntensity = 0;
          }
        }
      }
    });
  }

  /** Tint all materials by blending toward the given color. */
  tint(color: THREE.Color): void {
    this.root.traverse((node) => {
      if (node instanceof THREE.Mesh) {
        const materials = Array.isArray(node.material) ? node.material : [node.material];
        for (const mat of materials) {
          if (mat instanceof THREE.MeshStandardMaterial && !mat.userData.keepColor) {
            mat.color.copy(color);
            mat.emissive.copy(color);
            mat.emissiveIntensity = 0.15;
          }
        }
      }
    });
    this.captureBaseMaterialState();
  }

  dispose(): void {
    // Capture parent before removal so we can restore capsule visibility
    const parent = this.root.parent;
    if (parent) {
      parent.remove(this.root);
      const capsule = parent.getObjectByName("PlayerCapsule");
      if (capsule) capsule.visible = true;
    }
    this.root.traverse((node) => {
      if (node instanceof THREE.Mesh) {
        node.geometry.dispose();
        const mats = Array.isArray(node.material) ? node.material : [node.material];
        for (const mat of mats) {
          if (mat instanceof THREE.MeshStandardMaterial) {
            mat.map?.dispose();
            mat.normalMap?.dispose();
            mat.roughnessMap?.dispose();
            mat.metalnessMap?.dispose();
            mat.aoMap?.dispose();
            mat.emissiveMap?.dispose();
            mat.alphaMap?.dispose();
            mat.envMap?.dispose();
          }
          mat.dispose();
        }
      }
    });
    this.captureBaseMaterialState();
  }

  private static findRootBoneName(root: THREE.Object3D): string {
    let boneName = "";
    root.traverse((node) => {
      if (!boneName && (node as THREE.Bone).isBone) {
        boneName = node.name;
      }
    });
    return boneName || "root";
  }

  private static stripUnitScaleTracks(clip: THREE.AnimationClip): void {
    clip.tracks = clip.tracks.filter(
      (track) => !track.name.endsWith(".scale") || track.values.some((value) => Math.abs(value - 1) > 1e-4),
    );
  }

  private static stripRootMotion(clip: THREE.AnimationClip, rootBoneName: string): void {
    for (const track of clip.tracks) {
      if (track.name === `${rootBoneName}.position`) {
        const values = track.values;
        for (let i = 0; i < values.length; i += 3) {
          values[i] = 0; // X
          values[i + 1] = 0; // Y
          values[i + 2] = 0; // Z
        }
      }
    }
  }

  private captureBaseMaterialState(): void {
    this.baseMaterialState.clear();
    this.root.traverse((node) => {
      if (!(node instanceof THREE.Mesh)) return;
      const materials = Array.isArray(node.material) ? node.material : [node.material];
      for (const material of materials) {
        if (!(material instanceof THREE.MeshStandardMaterial)) continue;
        this.baseMaterialState.set(material, {
          color: material.color.clone(),
          emissive: material.emissive.clone(),
          emissiveIntensity: material.emissiveIntensity,
        });
      }
    });
  }
}
