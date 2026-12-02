import * as THREE from "three";
import { createStarGeometry } from "./starGeometry";
import { createToyMaterial, TOY_PALETTE } from "./toyStyle";

/**
 * Goal beacon: a toy lighthouse lantern. A turned, candy-striped plinth carries a glass orb in
 * a gold cage with a star on top; a charge ring spins round the orb while the hero powers it up,
 * and once lit a beam of light stands over it so the goal can be seen from across the level.
 * ObjectiveBeacon animates the parts this returns.
 */

/** Height of the orb's centre above the beacon's base. */
export const BEACON_ORB_HEIGHT = 1.62;
/** Height the light beam reaches above the base. */
export const BEACON_BEAM_HEIGHT = 11;
export const BEACON_IDLE_COLOR = 0x9be8ff;

const ORB_RADIUS = 0.3;
const CAGE_RADIUS = 0.43;
const CUP_TOP = 1.2;

export interface BeaconModel {
  root: THREE.Group;
  orb: THREE.Mesh;
  halo: THREE.Mesh;
  ring: THREE.Mesh;
  /** Cage, cap and star: bobs gently and lifts a little when the beacon is lit. */
  crown: THREE.Group;
  star: THREE.Mesh;
  beam: THREE.Mesh;
  orbMaterial: THREE.MeshStandardMaterial;
  haloMaterial: THREE.MeshBasicMaterial;
  ringMaterial: THREE.MeshBasicMaterial;
  starMaterial: THREE.MeshStandardMaterial;
  beamMaterial: THREE.MeshBasicMaterial;
}

function lathe(profile: [number, number][], segments = 32): THREE.BufferGeometry {
  return new THREE.LatheGeometry(
    profile.map(([r, y]) => new THREE.Vector2(r, y)),
    segments,
  );
}

function glow(color: number, opacity: number): THREE.MeshBasicMaterial {
  return new THREE.MeshBasicMaterial({
    color,
    transparent: true,
    opacity,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    toneMapped: false,
  });
}

/** An open cone of light whose brightness falls away with height (additive, so black is clear). */
function createBeamGeometry(): THREE.BufferGeometry {
  const height = BEACON_BEAM_HEIGHT - BEACON_ORB_HEIGHT;
  const geometry = new THREE.CylinderGeometry(0.5, 0.2, height, 24, 6, true).translate(0, height / 2, 0);
  const position = geometry.getAttribute("position");
  const colors = new Float32Array(position.count * 3);
  for (let i = 0; i < position.count; i++) {
    const t = position.getY(i) / height;
    colors.fill(Math.max(0, 1 - t) ** 1.6, i * 3, i * 3 + 3);
  }
  geometry.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  return geometry;
}

export function createBeaconModel(): BeaconModel {
  const root = new THREE.Group();
  root.name = "Beacon";
  const white = createToyMaterial(TOY_PALETTE.white, { roughness: 0.35 });
  const coral = createToyMaterial(TOY_PALETTE.coral, { roughness: 0.4 });
  const gold = createToyMaterial(TOY_PALETTE.sunny, { roughness: 0.3 });

  // Plinth: a wide foot, a waisted column and a cup that holds the lantern.
  const plinth = new THREE.Mesh(
    lathe([
      [0, 0],
      [0.66, 0],
      [0.72, 0.05],
      [0.72, 0.17],
      [0.64, 0.24],
      [0.44, 0.3],
      [0.32, 0.4],
      [0.26, 0.72],
      [0.28, 0.98],
      [0.38, 1.1],
      [0.46, CUP_TOP],
      [0, CUP_TOP],
    ]),
    white,
  );
  const footBand = new THREE.Mesh(new THREE.TorusGeometry(0.71, 0.05, 10, 36).rotateX(Math.PI / 2), coral);
  footBand.position.y = 0.11;
  const stripeLow = new THREE.Mesh(new THREE.CylinderGeometry(0.288, 0.312, 0.13, 28), coral);
  stripeLow.position.y = 0.5;
  const stripeHigh = new THREE.Mesh(new THREE.CylinderGeometry(0.278, 0.272, 0.13, 28), coral);
  stripeHigh.position.y = 0.82;
  const cupRim = new THREE.Mesh(new THREE.TorusGeometry(0.46, 0.055, 10, 36).rotateX(Math.PI / 2), gold);
  cupRim.position.y = CUP_TOP;
  root.add(plinth, footBand, stripeLow, stripeHigh, cupRim);

  // Lantern: the orb, and round it a cage of two gold hoops under a domed cap with a star.
  const orbMaterial = new THREE.MeshStandardMaterial({
    color: BEACON_IDLE_COLOR,
    emissive: 0x123247,
    emissiveIntensity: 0.25,
    roughness: 0.22,
    metalness: 0.05,
  });
  const orb = new THREE.Mesh(new THREE.SphereGeometry(ORB_RADIUS, 28, 20), orbMaterial);
  orb.position.y = BEACON_ORB_HEIGHT;

  const crown = new THREE.Group();
  crown.position.y = BEACON_ORB_HEIGHT;
  const hoopGeometry = new THREE.TorusGeometry(CAGE_RADIUS, 0.03, 8, 40);
  const hoopA = new THREE.Mesh(hoopGeometry, gold);
  const hoopB = new THREE.Mesh(hoopGeometry, gold);
  hoopB.rotation.y = Math.PI / 2;
  const cap = new THREE.Mesh(new THREE.SphereGeometry(0.17, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2), gold);
  cap.position.y = CAGE_RADIUS - 0.03;
  const starMaterial = createToyMaterial(TOY_PALETTE.sunny, {
    roughness: 0.28,
    emissive: TOY_PALETTE.sunny,
    emissiveIntensity: 0,
  });
  const star = new THREE.Mesh(createStarGeometry(0.2, 0.08), starMaterial);
  star.position.y = CAGE_RADIUS + 0.33;
  crown.add(hoopA, hoopB, cap, star);

  const ringMaterial = glow(0x9ef7cf, 0.12);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.56, 0.04, 10, 48), ringMaterial);
  ring.position.y = BEACON_ORB_HEIGHT;
  ring.rotation.x = Math.PI / 2;
  const haloMaterial = glow(0xa5ffe8, 0.08);
  const halo = new THREE.Mesh(new THREE.SphereGeometry(ORB_RADIUS * 1.18, 20, 16), haloMaterial);
  halo.position.y = BEACON_ORB_HEIGHT;

  const beamMaterial = glow(0xb6ffe0, 0);
  beamMaterial.vertexColors = true;
  beamMaterial.side = THREE.DoubleSide;
  const beam = new THREE.Mesh(createBeamGeometry(), beamMaterial);
  beam.position.y = BEACON_ORB_HEIGHT;
  beam.visible = false;

  root.add(orb, crown, ring, halo, beam);
  for (const mesh of [plinth, footBand, stripeLow, stripeHigh, cupRim, orb, hoopA, hoopB, cap, star]) {
    mesh.castShadow = true;
  }
  plinth.receiveShadow = true;
  return {
    root,
    orb,
    halo,
    ring,
    crown,
    star,
    beam,
    orbMaterial,
    haloMaterial,
    ringMaterial,
    starMaterial,
    beamMaterial,
  };
}
