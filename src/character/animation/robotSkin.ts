import { applyRimLight } from "@level/style/rimLight";
import * as THREE from "three";

/**
 * Turns the UAL mannequin into a glossy toy robot without new skinned geometry:
 * white painted-plastic shell, charcoal joints, and rigid accessories (visor, glowing eyes,
 * antenna, chest light) attached to the head and chest bones so they follow every clip.
 *
 * Accessories are sized from the head's own skinned vertices, so they fit whatever scale
 * CharacterModel applies.
 */
export interface RobotSkinOptions {
  shellColor?: THREE.ColorRepresentation;
  /** Chibi proportions: uniform scale applied to the head bone (accessories follow). */
  headScale?: number;
  /** Uniform scale applied to the hand bones. */
  handScale?: number;
  jointColor?: THREE.ColorRepresentation;
  glowColor?: THREE.ColorRepresentation;
}

export interface RobotSkin {
  /** Emissive materials (eyes, antenna tip, chest light) for blink/pulse effects. */
  glowMaterials: THREE.MeshStandardMaterial[];
  /** Accessory meshes (visor, eyes, …) so callers can toggle or tint them. */
  accessories: THREE.Object3D[];
}

const DEFAULTS = {
  shellColor: 0xf4f6fb,
  jointColor: 0x2b2f3a,
  glowColor: 0x3df2ff,
};

export function applyRobotSkin(root: THREE.Object3D, options: RobotSkinOptions = {}): RobotSkin {
  const shellColor = new THREE.Color(options.shellColor ?? DEFAULTS.shellColor);
  const jointColor = new THREE.Color(options.jointColor ?? DEFAULTS.jointColor);
  const glowColor = new THREE.Color(options.glowColor ?? DEFAULTS.glowColor);

  let skinnedMesh: THREE.SkinnedMesh | null = null;
  root.traverse((node) => {
    if (!(node instanceof THREE.Mesh)) return;
    if ((node as THREE.SkinnedMesh).isSkinnedMesh && !skinnedMesh) skinnedMesh = node as THREE.SkinnedMesh;
    const materials = Array.isArray(node.material) ? node.material : [node.material];
    for (const material of materials) {
      if (!(material instanceof THREE.MeshStandardMaterial)) continue;
      const isJoint = /joint/i.test(material.name);
      material.color.copy(isJoint ? jointColor : shellColor);
      // NPC tints recolour the shell only; joints keep their charcoal.
      material.userData.keepColor = isJoint;
      material.roughness = isJoint ? 0.48 : 0.26;
      material.metalness = isJoint ? 0.15 : 0;
      material.envMapIntensity = 1.1;
      material.needsUpdate = true;
      // A sky-cyan edge (the eye-glow hue) outlines the white shell against cream and white floors.
      if (!isJoint) applyRimLight(material, { color: 0x58b8f0, strength: 0.75, power: 2.2, mode: "tint" });
    }
  });

  const skin: RobotSkin = { glowMaterials: [], accessories: [] };
  const mesh = skinnedMesh as THREE.SkinnedMesh | null;
  if (!mesh) return skin;

  root.updateMatrixWorld(true);
  const head = findBone(mesh, "Head");
  const chest = findBone(mesh, "spine_03");
  if (!head) return skin;

  const headBox = measureBoneRegion(mesh, head);
  if (headBox.isEmpty()) return skin;
  const headSize = headBox.getSize(new THREE.Vector3());
  const headCenter = headBox.getCenter(new THREE.Vector3());
  const forward = root.getWorldDirection(new THREE.Vector3()).setY(0).normalize();
  const up = new THREE.Vector3(0, 1, 0);
  const right = new THREE.Vector3().crossVectors(up, forward).normalize();
  const radius = Math.max(headSize.x, headSize.z) * 0.5;

  const glow = (intensity: number) => {
    const material = new THREE.MeshStandardMaterial({
      color: 0x0b1016,
      emissive: glowColor,
      emissiveIntensity: intensity,
      roughness: 0.2,
    });
    material.userData.keepColor = true;
    skin.glowMaterials.push(material);
    return material;
  };

  // Accessories are built in world space around the rest-pose head, then re-parented to the bone.
  const headRig = new THREE.Group();
  headRig.name = "RobotHeadRig";
  headRig.position.copy(headCenter);
  headRig.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(right, up, forward));

  const visor = new THREE.Mesh(
    new THREE.SphereGeometry(1, 32, 20),
    keepColor(
      new THREE.MeshStandardMaterial({ color: 0x10131b, roughness: 0.12, metalness: 0.3, envMapIntensity: 1.4 }),
    ),
  );
  visor.name = "RobotVisor";
  visor.scale.set(radius * 0.9, headSize.y * 0.43, radius * 0.5);
  visor.position.set(0, -headSize.y * 0.09, radius * 0.6);
  visor.castShadow = false;
  headRig.add(visor);
  skin.accessories.push(visor);

  const eyeMaterial = glow(3.2);
  const eyeGeometry = new THREE.CapsuleGeometry(radius * 0.085, radius * 0.16, 4, 12);
  for (const side of [-1, 1]) {
    const eye = new THREE.Mesh(eyeGeometry, eyeMaterial);
    eye.name = side < 0 ? "RobotEyeL" : "RobotEyeR";
    eye.position.set(side * radius * 0.32, headSize.y * 0.01, radius * 1.06);
    eye.castShadow = false;
    headRig.add(eye);
    skin.accessories.push(eye);
  }

  const antennaMaterial = keepColor(new THREE.MeshStandardMaterial({ color: jointColor, roughness: 0.4 }));
  const stalk = new THREE.Mesh(
    new THREE.CylinderGeometry(radius * 0.05, radius * 0.06, radius * 0.75, 8),
    antennaMaterial,
  );
  stalk.name = "RobotAntenna";
  stalk.position.set(0, headSize.y * 0.5 + radius * 0.3, -radius * 0.05);
  headRig.add(stalk);
  const tip = new THREE.Mesh(new THREE.SphereGeometry(radius * 0.17, 16, 10), glow(2.4));
  tip.name = "RobotAntennaTip";
  tip.position.set(0, headSize.y * 0.5 + radius * 0.72, -radius * 0.05);
  headRig.add(tip);
  skin.accessories.push(stalk, tip);

  // Ear discs give the helmet silhouette.
  const earGeometry = new THREE.CylinderGeometry(radius * 0.32, radius * 0.32, radius * 0.18, 20);
  const earMaterial = new THREE.MeshStandardMaterial({ color: shellColor, roughness: 0.3 });
  for (const side of [-1, 1]) {
    const ear = new THREE.Mesh(earGeometry, earMaterial);
    ear.name = side < 0 ? "RobotEarL" : "RobotEarR";
    ear.rotation.z = Math.PI / 2;
    ear.position.set(side * radius * 0.98, 0, 0);
    ear.castShadow = true;
    headRig.add(ear);
    skin.accessories.push(ear);
  }

  head.attach(headRig);
  head.scale.setScalar(options.headScale ?? 1.32);
  const handScale = options.handScale ?? 1.15;
  for (const name of ["hand_l", "hand_r"]) findBone(mesh, name)?.scale.setScalar(handScale);

  if (chest) {
    const chestBox = measureBoneRegion(mesh, chest);
    if (!chestBox.isEmpty()) {
      const chestSize = chestBox.getSize(new THREE.Vector3());
      const chestCenter = chestBox.getCenter(new THREE.Vector3());
      const ring = new THREE.Mesh(new THREE.TorusGeometry(chestSize.x * 0.13, chestSize.x * 0.035, 10, 28), glow(2.2));
      ring.name = "RobotChestLight";
      ring.position.copy(chestCenter).addScaledVector(forward, chestSize.z * 0.5 + chestSize.x * 0.01);
      ring.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(right, up, forward));
      chest.attach(ring);
      skin.accessories.push(ring);
    }
  }

  return skin;
}

/** Flag a material so CharacterModel.tint() leaves it alone. */
function keepColor<T extends THREE.Material>(material: T): T {
  material.userData.keepColor = true;
  return material;
}

function findBone(mesh: THREE.SkinnedMesh, name: string): THREE.Bone | null {
  return mesh.skeleton.bones.find((bone) => bone.name === name) ?? null;
}

/** World-space box of the rest-pose vertices driven mostly by `bone`. */
function measureBoneRegion(mesh: THREE.SkinnedMesh, bone: THREE.Bone): THREE.Box3 {
  const box = new THREE.Box3();
  const boneIndex = mesh.skeleton.bones.indexOf(bone);
  const skinIndex = mesh.geometry.getAttribute("skinIndex");
  const skinWeight = mesh.geometry.getAttribute("skinWeight");
  if (boneIndex < 0 || !skinIndex || !skinWeight) return box;
  const vertex = new THREE.Vector3();
  for (let i = 0; i < skinIndex.count; i++) {
    let weight = 0;
    for (let c = 0; c < 4; c++) {
      if (skinIndex.getComponent(i, c) === boneIndex) weight += skinWeight.getComponent(i, c);
    }
    if (weight < 0.6) continue;
    mesh.getVertexPosition(i, vertex);
    box.expandByPoint(mesh.localToWorld(vertex));
  }
  return box;
}
