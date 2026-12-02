import * as THREE from "three";

/**
 * Stylized cotton-ball clouds: a cloud sea under the play area and puff clusters in the sky.
 * Every puff is one instance of a single InstancedMesh (one draw call, no shadows), lit by the
 * sun with a soft emissive lift so undersides stay bright like painted props.
 */
export interface ToyboxCloudOptions {
  /** World-space rectangle (XZ) the play area covers; clouds surround and underlay it. */
  bounds: THREE.Box2;
  /** Height of the cloud-sea tops. */
  seaY: number;
  /** Multiplies the puff budget (1 = desktop default). */
  density?: number;
  /** Seed for deterministic placement. */
  seed?: number;
}

const PUFF_GEOMETRY_DETAIL = 2;

/** Mulberry32: tiny deterministic PRNG so layouts are identical on every load. */
export function createRandom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function createToyboxClouds(options: ToyboxCloudOptions): THREE.InstancedMesh {
  const random = createRandom(options.seed ?? 1337);
  const density = Math.max(0.2, options.density ?? 1);
  const { bounds, seaY } = options;
  const center = bounds.getCenter(new THREE.Vector2());
  const size = bounds.getSize(new THREE.Vector2());

  const puffs: Array<{ position: THREE.Vector3; scale: THREE.Vector3 }> = [];
  const addCluster = (x: number, y: number, z: number, radius: number, count: number) => {
    for (let i = 0; i < count; i++) {
      const angle = random() * Math.PI * 2;
      const spread = radius * (0.25 + random() * 0.75);
      const s = radius * (0.45 + random() * 0.4);
      puffs.push({
        position: new THREE.Vector3(
          x + Math.cos(angle) * spread,
          y + random() * radius * 0.35,
          z + Math.sin(angle) * spread * 0.6,
        ),
        scale: new THREE.Vector3(s * 1.25, s * 0.85, s),
      });
    }
  };

  // Cloud sea: a ring of big clusters below the walkway edges, extending past the ends.
  const margin = 70;
  const seaClusters = Math.round(70 * density);
  for (let i = 0; i < seaClusters; i++) {
    const x = center.x + (random() - 0.5) * (size.x + margin * 2);
    const z = center.y + (random() - 0.5) * (size.y + margin * 2);
    // Keep the area directly under the walkway thinner so the island silhouette reads.
    const underWalkway = Math.abs(x - center.x) < size.x * 0.45 && Math.abs(z - center.y) < size.y * 0.5;
    if (underWalkway && random() < 0.6) continue;
    addCluster(x, seaY - random() * 6, z, 7 + random() * 7, 4 + Math.floor(random() * 3));
  }

  // Sky clusters: scattered well outside the play area, mid-height.
  const skyClusters = Math.round(26 * density);
  for (let i = 0; i < skyClusters; i++) {
    const side = random() < 0.5 ? -1 : 1;
    const x = center.x + side * (size.x * 0.5 + 45 + random() * 140);
    const z = center.y + (random() - 0.5) * (size.y + 200);
    addCluster(x, 18 + random() * 40, z, 5 + random() * 6, 5 + Math.floor(random() * 3));
  }

  const geometry = new THREE.IcosahedronGeometry(1, PUFF_GEOMETRY_DETAIL);
  const material = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 1,
    metalness: 0,
    emissive: 0xdde8ff,
    emissiveIntensity: 0.38,
  });
  const mesh = new THREE.InstancedMesh(geometry, material, puffs.length);
  mesh.name = "ToyboxClouds";
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  mesh.userData.noRaycast = true;
  mesh.raycast = () => {};

  const matrix = new THREE.Matrix4();
  const rotation = new THREE.Quaternion();
  const euler = new THREE.Euler();
  puffs.forEach((puff, i) => {
    rotation.setFromEuler(euler.set(0, random() * Math.PI * 2, 0));
    matrix.compose(puff.position, rotation, puff.scale);
    mesh.setMatrixAt(i, matrix);
  });
  mesh.instanceMatrix.needsUpdate = true;
  mesh.computeBoundingSphere();
  return mesh;
}
