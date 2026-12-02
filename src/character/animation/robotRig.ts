import { applyRimLight } from "@level/style/rimLight";
import { TOY_PALETTE } from "@level/style/toyStyle";
import * as THREE from "three";
import { mergeGeometries, mergeVertices } from "three/addons/utils/BufferGeometryUtils.js";
import { RobotFace } from "./robotFace";

/**
 * The hero: an original wind-up toy robot built for this package.
 *
 * It rides the Universal Animation Library skeleton, so every clip keeps working, but none of
 * the stock mannequin is drawn. Each body part is modelled here around the rest-pose joints
 * and bound rigidly to one bone (a ball-jointed toy), then merged into a single skinned mesh
 * with one draw call per material. Chibi proportions come from scaling the leg and arm bones
 * before the parts are built; `adaptClip` scales the pelvis track to match so feet stay planted.
 */

/** Uniform scale on the thigh bones (and so the whole leg): short toy legs. */
const LEG_SCALE = 0.5;
/** Uniform scale on the first spine bone: a compact torso (arms and head inherit it). */
const TORSO_SCALE = 0.82;

/** Height of the toe joint above the sole in the source skeleton (model units). */
const TOE_JOINT_HEIGHT = 0.015;

const MATERIAL_KEYS = ["shell", "accent", "joint", "screen", "gold"] as const;
type MaterialKey = (typeof MATERIAL_KEYS)[number];

const UP = new THREE.Vector3(0, 1, 0);
const ONE = new THREE.Vector3(1, 1, 1);

export interface RobotRig {
  /** The single skinned mesh holding every rigid body part. */
  mesh: THREE.SkinnedMesh;
  /** Eyes and mouth on the face screen. */
  face: RobotFace;
  /** Scale a clip's pelvis track to the shortened legs. Call once per clip. */
  adaptClip(clip: THREE.AnimationClip): void;
  /** Spin the wind-up key and animate the face. `speed` is planar speed in m/s. */
  update(dt: number, speed: number): void;
}

/** Collects rigid parts per material, each tagged with the bone that carries it. */
class PartSet {
  private readonly buckets = new Map<MaterialKey, THREE.BufferGeometry[]>();

  constructor(private readonly bones: THREE.Bone[]) {}

  add(key: MaterialKey, boneName: string, source: THREE.BufferGeometry): void {
    const boneIndex = this.bones.findIndex((bone) => bone.name === boneName);
    if (boneIndex < 0) return;
    const geometry = source.index ? source.toNonIndexed() : source;
    geometry.deleteAttribute("uv");
    const count = geometry.getAttribute("position").count;
    const skinIndex = new Uint16Array(count * 4);
    const skinWeight = new Float32Array(count * 4);
    for (let i = 0; i < count; i++) {
      skinIndex[i * 4] = boneIndex;
      skinWeight[i * 4] = 1;
    }
    geometry.setAttribute("skinIndex", new THREE.Uint16BufferAttribute(skinIndex, 4));
    geometry.setAttribute("skinWeight", new THREE.Float32BufferAttribute(skinWeight, 4));
    const bucket = this.buckets.get(key) ?? [];
    bucket.push(geometry);
    this.buckets.set(key, bucket);
  }

  /** One geometry with a group per material, in MATERIAL_KEYS order. */
  build(): THREE.BufferGeometry {
    const perMaterial = MATERIAL_KEYS.map((key) => {
      const merged = mergeGeometries(this.buckets.get(key) ?? [], false);
      return mergeVertices(merged, 1e-5);
    });
    return mergeGeometries(perMaterial, true);
  }
}

function ellipsoid(
  center: THREE.Vector3,
  radii: THREE.Vector3,
  rotation = new THREE.Quaternion(),
): THREE.BufferGeometry {
  return new THREE.SphereGeometry(1, 28, 18).applyMatrix4(new THREE.Matrix4().compose(center, rotation, radii));
}

function ball(center: THREE.Vector3, radius: number): THREE.BufferGeometry {
  return new THREE.SphereGeometry(radius, 20, 14).translate(center.x, center.y, center.z);
}

/**
 * A lathed limb segment from `from` to `to`. `profile` lists [t, radius] pairs with t running
 * 0..1 along the segment; a smooth curve is drawn through them. `depthScale` squashes the
 * cross-section along the segment's local Z before it is aimed.
 */
function segment(
  profile: ReadonlyArray<readonly [number, number]>,
  from: THREE.Vector3,
  to: THREE.Vector3,
  depthScale = 1,
): THREE.BufferGeometry {
  const axis = new THREE.Vector3().subVectors(to, from);
  const length = axis.length();
  const curve = new THREE.SplineCurve(profile.map(([t, radius]) => new THREE.Vector2(radius, t * length)));
  const points = curve.getPoints(20);
  for (const point of points) point.x = Math.max(0, point.x);
  const geometry = new THREE.LatheGeometry(points, 22);
  geometry.scale(1, 1, depthScale);
  const aim = new THREE.Quaternion().setFromUnitVectors(UP, axis.normalize());
  return geometry.applyMatrix4(new THREE.Matrix4().compose(from, aim, ONE));
}

/** A ring around `axis` at `center`. */
function ring(center: THREE.Vector3, axis: THREE.Vector3, radius: number, tube: number): THREE.BufferGeometry {
  const aim = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), axis.clone().normalize());
  return new THREE.TorusGeometry(radius, tube, 10, 28).applyMatrix4(new THREE.Matrix4().compose(center, aim, ONE));
}

/** Drop stale normals, weld the seams and recompute smooth normals after deforming a shape. */
function resmooth(geometry: THREE.BufferGeometry): THREE.BufferGeometry {
  geometry.deleteAttribute("normal");
  geometry.deleteAttribute("uv");
  const welded = mergeVertices(geometry, 1e-5);
  welded.computeVertexNormals();
  return welded;
}

/**
 * A pillow with a rounded-rectangle outline (superellipse in XY, sphere in depth): the shape
 * of the face screen, read as a little toy television rather than a wraparound visor.
 */
function pillow(center: THREE.Vector3, radii: THREE.Vector3, exponent = 4): THREE.BufferGeometry {
  const geometry = new THREE.SphereGeometry(1, 40, 28);
  // Sphere poles sit on Y; turn them to Z so the outline (the equator) carries the detail.
  geometry.rotateX(Math.PI / 2);
  const position = geometry.getAttribute("position");
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i);
    const y = position.getY(i);
    const planar = Math.hypot(x, y);
    if (planar > 1e-6) {
      const cos = Math.abs(x / planar);
      const sin = Math.abs(y / planar);
      const stretch = (cos ** exponent + sin ** exponent) ** (-1 / exponent);
      position.setXY(i, x * stretch, y * stretch);
    }
  }
  const smooth = resmooth(geometry);
  return smooth.applyMatrix4(new THREE.Matrix4().compose(center, new THREE.Quaternion(), radii));
}

/** Rounded boot: an ellipsoid with the underside pressed flat onto the sole plane. */
function boot(center: THREE.Vector3, radii: THREE.Vector3, soleY: number): THREE.BufferGeometry {
  const geometry = ellipsoid(center, radii);
  const position = geometry.getAttribute("position");
  for (let i = 0; i < position.count; i++) {
    if (position.getY(i) < soleY) position.setY(i, soleY);
  }
  return resmooth(geometry);
}

function star(center: THREE.Vector3, outerRadius: number, depth: number): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  for (let i = 0; i < 10; i++) {
    const radius = i % 2 === 0 ? outerRadius : outerRadius * 0.52;
    const angle = Math.PI / 2 + (i * Math.PI) / 5;
    const x = Math.cos(angle) * radius;
    const y = Math.sin(angle) * radius;
    if (i === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  }
  shape.closePath();
  const bevel = depth * 0.45;
  const geometry = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: true,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: 2,
  });
  return geometry.translate(center.x, center.y, center.z);
}

function createMaterials(): Record<MaterialKey, THREE.MeshStandardMaterial> {
  const shell = new THREE.MeshStandardMaterial({ color: TOY_PALETTE.white, roughness: 0.26, envMapIntensity: 1.1 });
  const accent = new THREE.MeshStandardMaterial({ color: TOY_PALETTE.coral, roughness: 0.3, envMapIntensity: 1.1 });
  const joint = new THREE.MeshStandardMaterial({ color: TOY_PALETTE.charcoal, roughness: 0.48, metalness: 0.15 });
  const screen = new THREE.MeshStandardMaterial({
    color: 0x17142a,
    roughness: 0.1,
    metalness: 0.3,
    envMapIntensity: 1.4,
  });
  const gold = new THREE.MeshStandardMaterial({
    color: TOY_PALETTE.sunny,
    roughness: 0.28,
    metalness: 0.35,
    envMapIntensity: 1.2,
  });
  shell.name = "RobotShell";
  accent.name = "RobotAccent";
  joint.name = "RobotJoint";
  screen.name = "RobotScreen";
  gold.name = "RobotGold";
  // Colour variants repaint the accent only; the rest of the toy keeps its paint.
  for (const material of [shell, joint, screen, gold]) material.userData.keepColor = true;
  // A sky-blue edge outlines the white shell against cream and white floors.
  applyRimLight(shell, { color: 0x58b8f0, strength: 0.75, power: 2.2, mode: "tint" });
  applyRimLight(accent, { color: 0xffd9c2, strength: 0.45, power: 2.6 });
  return { shell, accent, joint, screen, gold };
}

/** Wind-up key: a stem along +Y with a two-loop grip, spun about its stem. */
function createKeyGeometry(): THREE.BufferGeometry {
  const stem = new THREE.CylinderGeometry(0.018, 0.022, 0.1, 12).translate(0, 0.05, 0);
  const collar = new THREE.CylinderGeometry(0.04, 0.045, 0.022, 16).translate(0, 0.011, 0);
  const loops = [-1, 1].map((side) => new THREE.TorusGeometry(0.043, 0.015, 10, 22).translate(side * 0.05, 0.14, 0));
  return mergeGeometries([stem, collar, ...loops], false);
}

/**
 * Replace the drawn mannequin under `root` with the toy robot. `root` must be the loaded
 * character scene (bones in their rest pose). Returns null if the skeleton is not the
 * expected one, leaving `root` untouched.
 */
export function buildRobotRig(root: THREE.Object3D): RobotRig | null {
  let source: THREE.SkinnedMesh | null = null;
  root.traverse((node) => {
    if (!source && (node as THREE.SkinnedMesh).isSkinnedMesh) source = node as THREE.SkinnedMesh;
  });
  const sourceMesh = source as THREE.SkinnedMesh | null;
  if (!sourceMesh) return null;
  const bones = sourceMesh.skeleton.bones;
  const bone = (name: string) => bones.find((candidate) => candidate.name === name) ?? null;
  const required = [
    "pelvis",
    "spine_01",
    "spine_03",
    "neck_01",
    "Head",
    "thigh_l",
    "foot_l",
    "ball_l",
    "upperarm_l",
    "hand_l",
  ];
  if (required.some((name) => !bone(name))) return null;

  // 1. Chibi proportions: short legs and a compact torso (arms shrink with it), with the pelvis lowered
  //    to match the legs so the soles stay on the ground.
  root.updateMatrixWorld(true);
  const toRoot = root.matrixWorld.clone().invert();
  const joint = (name: string) => {
    const target = bone(name);
    const position = new THREE.Vector3();
    if (target) position.setFromMatrixPosition(target.matrixWorld).applyMatrix4(toRoot);
    return position;
  };
  // Feet keep their full size (big toy boots whose toes still bend), so shortening the legs
  // by LEG_SCALE must leave the ankle that much higher than a plain scale would.
  const ankleLift = (joint("foot_l").y - (joint("ball_l").y - TOE_JOINT_HEIGHT)) * (1 - LEG_SCALE);
  const pelvisBone = bone("pelvis") as THREE.Bone;
  const pelvisParentTurn = new THREE.Quaternion();
  if (pelvisBone.parent) {
    pelvisParentTurn.setFromRotationMatrix(new THREE.Matrix4().multiplyMatrices(toRoot, pelvisBone.parent.matrixWorld));
  }
  /** Model-space up, expressed in the space the pelvis position is keyed in. */
  const pelvisLift = new THREE.Vector3(0, ankleLift, 0).applyQuaternion(pelvisParentTurn.invert());
  const shortenPelvis = (values: { [index: number]: number }, offset: number) => {
    values[offset] = values[offset] * LEG_SCALE + pelvisLift.x;
    values[offset + 1] = values[offset + 1] * LEG_SCALE + pelvisLift.y;
    values[offset + 2] = values[offset + 2] * LEG_SCALE + pelvisLift.z;
  };

  for (const side of ["l", "r"]) {
    bone(`thigh_${side}`)?.scale.setScalar(LEG_SCALE);
    bone(`foot_${side}`)?.scale.setScalar(1 / LEG_SCALE);
  }
  bone("spine_01")?.scale.setScalar(TORSO_SCALE);
  const pelvisRest = pelvisBone.position.toArray();
  shortenPelvis(pelvisRest, 0);
  pelvisBone.position.fromArray(pelvisRest);
  root.updateMatrixWorld(true);
  const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

  const parts = new PartSet(bones);
  const pelvis = joint("pelvis");
  const spine1 = joint("spine_01");
  const spine3 = joint("spine_03");
  const neck = joint("neck_01");
  const headJoint = joint("Head");
  const soleY = joint("ball_l").y - TOE_JOINT_HEIGHT;

  // 2. Hips, waist and a barrel chest with a star badge.
  const bodyZ = (spine1.z + spine3.z) / 2 + 0.015;
  const chestDepth = 0.86;
  parts.add("accent", "pelvis", ellipsoid(v(0, pelvis.y + 0.03, bodyZ), v(0.2, 0.125, 0.16)));
  parts.add("joint", "spine_01", ball(v(0, spine1.y + 0.02, bodyZ), 0.128));
  const chestBottom = v(0, spine1.y + 0.065, bodyZ);
  const chestTop = v(0, neck.y + 0.035, bodyZ);
  parts.add(
    "shell",
    "spine_03",
    segment(
      [
        [0, 0],
        [0.04, 0.12],
        [0.2, 0.178],
        [0.45, 0.198],
        [0.68, 0.182],
        [0.85, 0.136],
        [0.96, 0.08],
        [1, 0],
      ],
      chestBottom,
      chestTop,
      chestDepth,
    ),
  );
  const badgeY = chestBottom.y + (chestTop.y - chestBottom.y) * 0.5;
  const chestHalfDepth = 0.197 * chestDepth;
  parts.add("gold", "spine_03", star(v(0, badgeY, bodyZ + chestHalfDepth - 0.014), 0.068, 0.012));
  parts.add("joint", "neck_01", ball(v(0, (neck.y + headJoint.y) / 2, neck.z + 0.01), 0.075));

  // 3. Arms: pauldron, upper arm, elbow, flared forearm, cuff, mitten and thumb.
  for (const side of ["l", "r"] as const) {
    const sign = side === "l" ? 1 : -1;
    const shoulder = joint(`upperarm_${side}`);
    const elbow = joint(`lowerarm_${side}`);
    const wrist = joint(`hand_${side}`);
    const along = new THREE.Vector3().subVectors(wrist, elbow).normalize();
    parts.add("accent", `upperarm_${side}`, ball(shoulder, 0.09));
    parts.add(
      "shell",
      `upperarm_${side}`,
      segment(
        [
          [0, 0.062],
          [0.5, 0.064],
          [1, 0.056],
        ],
        shoulder,
        elbow,
      ),
    );
    parts.add("joint", `lowerarm_${side}`, ball(elbow, 0.06));
    parts.add(
      "shell",
      `lowerarm_${side}`,
      segment(
        [
          [0, 0.054],
          [0.45, 0.07],
          [0.85, 0.094],
          [0.97, 0.094],
          [1.03, 0],
        ],
        elbow,
        wrist,
      ),
    );
    parts.add("gold", `lowerarm_${side}`, ring(elbow.clone().lerp(wrist, 0.86), along, 0.09, 0.017));
    const palm = wrist.clone().addScaledVector(along, 0.09);
    parts.add("accent", `hand_${side}`, ellipsoid(palm, v(0.115, 0.092, 0.108)));
    parts.add(
      "accent",
      `hand_${side}`,
      ellipsoid(v(wrist.x + sign * 0.06, wrist.y - 0.028, wrist.z + 0.1), v(0.052, 0.046, 0.052)),
    );
  }

  // 4. Legs: hip ball, thigh, knee, bell-bottom shin, cuff and a chunky boot on a dark sole.
  for (const side of ["l", "r"] as const) {
    const hip = joint(`thigh_${side}`);
    const knee = joint(`calf_${side}`);
    const ankle = joint(`foot_${side}`);
    parts.add("joint", `thigh_${side}`, ball(hip, 0.08));
    parts.add(
      "shell",
      `thigh_${side}`,
      segment(
        [
          [0, 0.084],
          [0.5, 0.082],
          [1, 0.07],
        ],
        hip,
        knee,
      ),
    );
    parts.add("joint", `calf_${side}`, ball(knee, 0.07));
    const shinEnd = v(ankle.x, ankle.y + 0.04, ankle.z);
    parts.add(
      "shell",
      `calf_${side}`,
      segment(
        [
          [0, 0.064],
          [0.5, 0.078],
          [0.9, 0.092],
          [1, 0.088],
        ],
        knee,
        shinEnd,
      ),
    );
    parts.add("gold", `calf_${side}`, ring(shinEnd, UP, 0.088, 0.017));
    // The boot is hinged at the toe joint: heel on the foot bone, toe cap on the toe bone.
    const toe = joint(`ball_${side}`);
    const heel = v(ankle.x, soleY + 0.082, ankle.z + 0.03);
    parts.add("accent", `foot_${side}`, boot(heel, v(0.1, 0.098, 0.128), soleY + 0.01));
    parts.add("joint", `foot_${side}`, boot(v(heel.x, soleY + 0.018, heel.z), v(0.096, 0.024, 0.122), soleY));
    const cap = v(toe.x, soleY + 0.062, toe.z + 0.022);
    parts.add("accent", `ball_${side}`, boot(cap, v(0.098, 0.07, 0.1), soleY + 0.01));
    parts.add("joint", `ball_${side}`, boot(v(cap.x, soleY + 0.018, cap.z), v(0.094, 0.024, 0.094), soleY));
  }

  // 5. Head: big white helmet, tilted coral cap with a rim, ear dials and a toy-television face.
  const headRadii = v(0.34, 0.315, 0.325);
  const headCenter = v(0, headJoint.y + 0.27, headJoint.z + 0.02);
  parts.add("shell", "Head", ellipsoid(headCenter, headRadii));

  const capTilt = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -0.36);
  const capAngle = Math.PI * 0.42;
  const capRadii = headRadii.clone().multiplyScalar(1.035);
  const capMatrix = new THREE.Matrix4().compose(headCenter, capTilt, capRadii);
  parts.add("accent", "Head", new THREE.SphereGeometry(1, 32, 14, 0, Math.PI * 2, 0, capAngle).applyMatrix4(capMatrix));
  const rim = new THREE.TorusGeometry(Math.sin(capAngle), 0.042, 10, 40)
    .rotateX(Math.PI / 2)
    .translate(0, Math.cos(capAngle), 0)
    .applyMatrix4(capMatrix);
  parts.add("accent", "Head", rim);
  const crown = v(0, 1, 0).applyQuaternion(capTilt).multiply(capRadii).add(headCenter);
  parts.add("gold", "Head", ellipsoid(crown, v(0.056, 0.032, 0.056), capTilt));

  for (const sign of [-1, 1]) {
    const earX = headCenter.x + sign * headRadii.x * 0.96;
    const dial = new THREE.CylinderGeometry(0.105, 0.105, 0.07, 24)
      .rotateZ(Math.PI / 2)
      .translate(earX, headCenter.y - 0.03, headCenter.z - 0.01);
    parts.add("accent", "Head", dial);
    parts.add(
      "gold",
      "Head",
      ellipsoid(v(earX + sign * 0.034, headCenter.y - 0.03, headCenter.z - 0.01), v(0.024, 0.06, 0.06)),
    );
  }

  const screenCenter = v(headCenter.x, headCenter.y - 0.03, headCenter.z + 0.19);
  const screenRadii = v(0.255, 0.185, 0.152);
  parts.add("shell", "Head", pillow(screenCenter, v(0.283, 0.213, 0.138)));
  parts.add("screen", "Head", pillow(screenCenter, screenRadii));

  // 6. One skinned mesh, bound in this adjusted rest pose.
  const materials = createMaterials();
  const mesh = new THREE.SkinnedMesh(
    parts.build(),
    MATERIAL_KEYS.map((key) => materials[key]),
  );
  mesh.name = "ToyRobot";
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  root.add(mesh);
  mesh.updateMatrixWorld(true);
  mesh.bind(new THREE.Skeleton(bones));
  // Poses move parts well outside the rest-pose bounds; cull against a generous sphere.
  mesh.computeBoundingSphere();
  if (mesh.boundingSphere) mesh.boundingSphere.radius *= 1.6;
  sourceMesh.removeFromParent();

  // 7. Wind-up key on the back, and the face on the screen: separate meshes so they can animate.
  const key = new THREE.Mesh(createKeyGeometry(), materials.gold);
  key.name = "RobotKey";
  key.castShadow = true;
  const keyMount = new THREE.Group();
  keyMount.name = "RobotKeyMount";
  keyMount.position.set(0, badgeY, bodyZ - chestHalfDepth + 0.012);
  keyMount.scale.setScalar(1.25);
  keyMount.rotation.x = -Math.PI / 2;
  keyMount.add(key);
  root.add(keyMount);
  keyMount.updateMatrixWorld(true);
  bone("spine_03")?.attach(keyMount);

  const face = new RobotFace(screenRadii);
  face.group.position.copy(screenCenter);
  root.add(face.group);
  face.group.updateMatrixWorld(true);
  bone("Head")?.attach(face.group);

  let keySpin = 0;
  return {
    mesh,
    face,
    adaptClip(clip) {
      for (const track of clip.tracks) {
        if (track.name !== "pelvis.position") continue;
        for (let i = 0; i < track.values.length; i += 3) shortenPelvis(track.values, i);
      }
    },
    update(dt, speed) {
      // The key idles round slowly and whirs up with running speed.
      keySpin = (keySpin + (1.4 + Math.min(speed, 9) * 2.4) * dt) % (Math.PI * 2);
      key.rotation.y = keySpin;
      face.update(dt);
    },
  };
}
