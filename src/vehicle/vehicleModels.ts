import { createToyMaterial, TOY_PALETTE } from "@level/style/toyStyle";
import * as THREE from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

/**
 * Toy vehicle models, built in code. Both face -Z with the ground at the heights their
 * controllers expect; the controllers own all motion and only reach in for the named parts.
 */

function mesh(geometry: THREE.BufferGeometry, material: THREE.Material, castShadow = true): THREE.Mesh {
  const result = new THREE.Mesh(geometry, material);
  result.castShadow = castShadow;
  return result;
}

/** Merge parts that share a material into one geometry (one draw call). */
function merge(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const merged = mergeGeometries(
    parts.map((part) => (part.index ? part.toNonIndexed() : part)),
    false,
  );
  if (!merged) throw new Error("vehicleModels: parts could not be merged");
  return merged;
}

/** Wind-up key along +Y: a stem with a two-loop grip. */
function createKeyGeometry(): THREE.BufferGeometry {
  const stem = new THREE.CylinderGeometry(0.035, 0.045, 0.24, 12).translate(0, 0.12, 0);
  const collar = new THREE.CylinderGeometry(0.09, 0.1, 0.05, 16).translate(0, 0.025, 0);
  const loops = [-1, 1].map((side) => new THREE.TorusGeometry(0.1, 0.034, 10, 22).translate(side * 0.115, 0.33, 0));
  return merge([stem, collar, ...loops]);
}

export interface CarModel {
  group: THREE.Group;
  /** Everything riding on the suspension; the controller leans it into turns and landings. */
  body: THREE.Group;
  taillights: THREE.Mesh[];
  /** Wind-up key on the tail; spin it about its local Y with the car's speed. */
  key: THREE.Object3D;
}

/** Side silhouette of the buggy tub: x runs nose (-) to tail (+), y is height about the body centre. */
function createTubGeometry(): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(-1.85, -0.22);
  shape.quadraticCurveTo(-2.08, -0.2, -2.05, 0.02);
  shape.quadraticCurveTo(-2.02, 0.2, -1.7, 0.24);
  shape.quadraticCurveTo(-1.1, 0.3, -0.8, 0.44);
  shape.lineTo(-0.7, 0.44);
  shape.quadraticCurveTo(-0.62, 0.3, -0.5, 0.28);
  shape.lineTo(0.75, 0.28);
  shape.quadraticCurveTo(0.95, 0.3, 1.05, 0.46);
  shape.quadraticCurveTo(1.6, 0.52, 1.95, 0.4);
  shape.quadraticCurveTo(2.1, 0.3, 2.05, 0);
  shape.quadraticCurveTo(2.02, -0.2, 1.8, -0.22);
  shape.closePath();
  const width = 1.46;
  return new THREE.ExtrudeGeometry(shape, {
    depth: width,
    bevelEnabled: true,
    bevelThickness: 0.14,
    bevelSize: 0.12,
    // Keep the rounded edge inside the drawn outline, so lamps and bumpers meet the surface.
    bevelOffset: -0.12,
    bevelSegments: 4,
    curveSegments: 10,
  })
    .translate(0, 0, -width / 2)
    .rotateY(-Math.PI / 2);
}

/**
 * A wind-up toy buggy: a shaped coral tub with a bubble canopy, fenders over open wheels,
 * round lamps, a rear wing and a brass key in the tail. `bodyY` is the tub's centre height.
 */
export function createCarModel(bodyY: number, wheelCentres: readonly THREE.Vector3[]): CarModel {
  const group = new THREE.Group();
  const body = new THREE.Group();
  group.add(body);

  const paint = createToyMaterial(TOY_PALETTE.coral, { roughness: 0.28 });
  const white = createToyMaterial(TOY_PALETTE.white, { roughness: 0.36 });
  const dark = createToyMaterial(TOY_PALETTE.charcoal, { roughness: 0.55 });
  const gold = createToyMaterial(TOY_PALETTE.sunny, { roughness: 0.25 });
  const glass = createToyMaterial(0x2b5a7a, { roughness: 0.05, emissive: 0x3aa8d8, emissiveIntensity: 0.22 });

  const tub = mesh(createTubGeometry(), paint);
  tub.position.y = bodyY;
  tub.receiveShadow = true;
  body.add(tub);

  // Running boards between the wheels and bumpers at both ends.
  const boards = [-1, 1].map((side) =>
    new RoundedBoxGeometry(0.2, 0.14, 1.9, 3, 0.06).translate(side * 0.9, bodyY - 0.16, 0),
  );
  const bumpers = [-1, 1].map((end) =>
    new RoundedBoxGeometry(1.9, 0.18, 0.2, 3, 0.08).translate(0, bodyY - 0.14, end * 2.08),
  );
  // Fenders arch over each wheel.
  const fenders = wheelCentres.map((centre) =>
    new THREE.TorusGeometry(0.5, 0.08, 8, 16, Math.PI)
      .rotateY(Math.PI / 2)
      .scale(2.5, 1, 1)
      .translate(centre.x, centre.y, centre.z),
  );
  // Rear wing on two struts.
  const wing = new RoundedBoxGeometry(1.74, 0.07, 0.44, 3, 0.03).translate(0, bodyY + 0.9, 1.72);
  const struts = [-1, 1].map((side) =>
    new THREE.CylinderGeometry(0.04, 0.05, 0.46, 8).translate(side * 0.5, bodyY + 0.66, 1.72),
  );
  const canopyRim = new THREE.TorusGeometry(0.62, 0.055, 8, 32)
    .rotateX(Math.PI / 2)
    .scale(1.08, 1, 1.45)
    .translate(0, bodyY + 0.27, 0.12);
  body.add(mesh(merge([...boards, ...bumpers, ...fenders, wing, ...struts, canopyRim]), white));

  const wingEnds = [-1, 1].map((side) =>
    new RoundedBoxGeometry(0.07, 0.26, 0.5, 3, 0.03).translate(side * 0.88, bodyY + 0.86, 1.72),
  );
  body.add(mesh(merge(wingEnds), paint));

  const canopy = mesh(
    new THREE.SphereGeometry(0.62, 28, 14, 0, Math.PI * 2, 0, Math.PI / 2).scale(1.08, 1.02, 1.45),
    glass,
    false,
  );
  canopy.position.set(0, bodyY + 0.27, 0.12);
  body.add(canopy);

  // Lamp bezels, twin exhausts and an aerial.
  const bezels = [-1, 1].flatMap((side) => [
    new THREE.TorusGeometry(0.19, 0.04, 8, 20).translate(side * 0.52, bodyY + 0.05, -2.04),
    new THREE.TorusGeometry(0.15, 0.035, 8, 20).translate(side * 0.56, bodyY + 0.14, 2.06),
  ]);
  const exhausts = [-1, 1].map((side) =>
    new THREE.CylinderGeometry(0.07, 0.085, 0.3, 12).rotateX(Math.PI / 2).translate(side * 0.34, bodyY - 0.15, 2.14),
  );
  const aerial = new THREE.CylinderGeometry(0.014, 0.018, 0.95, 6).rotateX(0.16).translate(-0.62, bodyY + 0.86, 1.18);
  body.add(mesh(merge([...bezels, ...exhausts, aerial]), dark));

  const lampGeometry = new THREE.SphereGeometry(0.17, 18, 12).scale(1, 1, 0.55);
  const headlightMaterial = new THREE.MeshStandardMaterial({
    color: 0xfff5e8,
    emissive: 0xffe8a8,
    emissiveIntensity: 2.4,
    roughness: 0.2,
  });
  const taillightMaterial = new THREE.MeshStandardMaterial({
    color: 0xff3b4a,
    emissive: 0xff3b4a,
    emissiveIntensity: 1.5,
    roughness: 0.2,
  });
  const taillights: THREE.Mesh[] = [];
  for (const side of [-1, 1]) {
    const headlight = mesh(lampGeometry, headlightMaterial, false);
    headlight.position.set(side * 0.52, bodyY + 0.05, -2.03);
    body.add(headlight);
    const taillight = mesh(lampGeometry, taillightMaterial, false);
    taillight.scale.setScalar(0.8);
    taillight.position.set(side * 0.56, bodyY + 0.14, 2.05);
    body.add(taillight);
    taillights.push(taillight);
  }

  const aerialTip = mesh(new THREE.SphereGeometry(0.06, 12, 10), gold, false);
  aerialTip.position.set(-0.62, bodyY + 1.33, 1.26);
  body.add(aerialTip);

  // The key sticks out of the tail and turns about its own stem.
  const keyMount = new THREE.Group();
  keyMount.position.set(0, bodyY + 0.1, 2.05);
  keyMount.rotation.x = Math.PI / 2;
  const key = mesh(createKeyGeometry(), gold);
  keyMount.add(key);
  body.add(keyMount);

  return { group, body, taillights, key };
}

/** One wheel with its axle along X: a treaded tyre, a bright hub and bolts that show the spin. */
export function createCarWheel(radius: number): THREE.Group {
  const width = 0.3;
  const half = width / 2;
  const wheel = new THREE.Group();

  const tyreProfile = [
    new THREE.Vector2(radius * 0.6, -half),
    new THREE.Vector2(radius * 0.9, -half),
    new THREE.Vector2(radius, -half + 0.05),
    new THREE.Vector2(radius, half - 0.05),
    new THREE.Vector2(radius * 0.9, half),
    new THREE.Vector2(radius * 0.6, half),
  ];
  const tyreParts: THREE.BufferGeometry[] = [new THREE.LatheGeometry(tyreProfile, 22)];
  const TREADS = 12;
  for (let i = 0; i < TREADS; i++) {
    const angle = (i / TREADS) * Math.PI * 2;
    tyreParts.push(new THREE.BoxGeometry(0.07, width * 0.86, 0.035).translate(0, 0, radius + 0.008).rotateY(angle));
  }
  const tyre = mesh(
    merge(tyreParts).rotateZ(Math.PI / 2),
    createToyMaterial(TOY_PALETTE.charcoal, { roughness: 0.72 }),
  );
  wheel.add(tyre);

  const hub = mesh(
    new THREE.CylinderGeometry(radius * 0.62, radius * 0.62, width + 0.02, 18).rotateZ(Math.PI / 2),
    createToyMaterial(TOY_PALETTE.sunny, { roughness: 0.28 }),
    false,
  );
  wheel.add(hub);

  const capParts: THREE.BufferGeometry[] = [
    new THREE.CylinderGeometry(radius * 0.26, radius * 0.26, width + 0.08, 14).rotateZ(Math.PI / 2),
  ];
  for (let i = 0; i < 5; i++) {
    const angle = (i / 5) * Math.PI * 2;
    for (const side of [-1, 1]) {
      capParts.push(
        new THREE.SphereGeometry(0.03, 8, 6).translate(
          side * (half + 0.012),
          Math.cos(angle) * radius * 0.44,
          Math.sin(angle) * radius * 0.44,
        ),
      );
    }
  }
  wheel.add(mesh(merge(capParts), createToyMaterial(TOY_PALETTE.white, { roughness: 0.3 }), false));
  return wheel;
}

export interface DroneModel {
  group: THREE.Group;
  /** Spin each about its local Y. */
  rotors: THREE.Object3D[];
}

/**
 * A toy quadcopter: a saucer pod with a coral belly and a glowing eye, four arms out to
 * ring-guarded rotors, stubby feet and an aerial. Fits the drone's 1.2 x 0.4 x 1.2 collider
 * (nothing reaches below y = -0.2).
 */
export function createDroneModel(): DroneModel {
  const group = new THREE.Group();
  const white = createToyMaterial(TOY_PALETTE.white, { roughness: 0.32 });
  const coral = createToyMaterial(TOY_PALETTE.coral, { roughness: 0.34 });
  const sunny = createToyMaterial(TOY_PALETTE.sunny, { roughness: 0.3 });
  const dark = createToyMaterial(TOY_PALETTE.charcoal, { roughness: 0.4 });
  const POD_Y = 0.08;

  const pod = mesh(new THREE.SphereGeometry(0.5, 28, 18).scale(1, 0.5, 1.1), white);
  pod.position.y = POD_Y;
  pod.receiveShadow = true;
  group.add(pod);

  const motorOffsets = [
    [0.75, 0.75],
    [-0.75, 0.75],
    [0.75, -0.75],
    [-0.75, -0.75],
  ] as const;
  const up = new THREE.Vector3(0, 1, 0);

  // Coral: the belly, the arms and the aerial's ball.
  const coralParts: THREE.BufferGeometry[] = [
    new THREE.SphereGeometry(0.508, 28, 10, 0, Math.PI * 2, Math.PI * 0.58, Math.PI * 0.42)
      .scale(1, 0.5, 1.1)
      .translate(0, POD_Y, 0),
    new THREE.SphereGeometry(0.05, 10, 8).translate(0.16, POD_Y + 0.62, 0.22),
  ];
  for (const [x, z] of motorOffsets) {
    const reach = new THREE.Vector3(x, 0, z);
    const arm = new THREE.CapsuleGeometry(0.055, reach.length() - 0.45, 4, 10);
    arm.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(up, reach.clone().normalize()));
    arm.translate(x * 0.62, POD_Y, z * 0.62);
    coralParts.push(arm);
  }
  group.add(mesh(merge(coralParts), coral));

  // White: the prop guards.
  const guards = motorOffsets.map(([x, z]) =>
    new THREE.TorusGeometry(0.42, 0.032, 8, 30).rotateX(Math.PI / 2).translate(x, POD_Y + 0.1, z),
  );
  group.add(mesh(merge(guards), white));

  // Sunny: motor pods and the dome on top.
  const sunnyParts: THREE.BufferGeometry[] = motorOffsets.map(([x, z]) =>
    new THREE.CapsuleGeometry(0.11, 0.1, 4, 12).translate(x, POD_Y + 0.02, z),
  );
  sunnyParts.push(
    new THREE.SphereGeometry(0.15, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2).translate(0, POD_Y + 0.22, 0.06),
  );
  group.add(mesh(merge(sunnyParts), sunny));

  // Dark: the visor, four feet and the aerial.
  const darkParts: THREE.BufferGeometry[] = [
    new THREE.SphereGeometry(0.21, 18, 12).scale(1.3, 0.72, 0.45).translate(0, POD_Y + 0.02, -0.47),
    new THREE.CylinderGeometry(0.012, 0.016, 0.42, 6).rotateX(0.3).translate(0.16, POD_Y + 0.42, 0.16),
  ];
  for (const [x, z] of motorOffsets) {
    darkParts.push(new THREE.CapsuleGeometry(0.035, 0.1, 3, 8).translate(x * 0.4, -0.115, z * 0.4));
  }
  group.add(mesh(merge(darkParts), dark));

  const eye = mesh(
    new THREE.SphereGeometry(0.085, 14, 10).scale(1.5, 0.9, 0.5),
    new THREE.MeshStandardMaterial({ color: 0x9ff3ff, emissive: 0x2ed3e6, emissiveIntensity: 2.2, roughness: 0.3 }),
    false,
  );
  eye.position.set(0, POD_Y + 0.02, -0.555);
  group.add(eye);

  // Rotors: two-blade props inside a faint disc that reads as motion blur.
  const bladeGeometry = merge([0, Math.PI / 2].map((turn) => new THREE.BoxGeometry(0.76, 0.014, 0.085).rotateY(turn)));
  const discGeometry = new THREE.CylinderGeometry(0.38, 0.38, 0.006, 24);
  const discMaterial = new THREE.MeshStandardMaterial({
    color: 0xbff4ff,
    roughness: 0.25,
    transparent: true,
    opacity: 0.3,
    depthWrite: false,
  });
  const rotors = motorOffsets.map(([x, z]) => {
    const rotor = new THREE.Group();
    rotor.position.set(x, POD_Y + 0.15, z);
    rotor.add(mesh(bladeGeometry, dark, false), mesh(discGeometry, discMaterial, false));
    group.add(rotor);
    return rotor;
  });

  return { group, rotors };
}
