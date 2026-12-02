import * as THREE from "three";

/**
 * Procedural "toybox" sky: a saturated gradient dome with a warm HDR sun. It is baked
 * once through PMREM and used as both the
 * scene background and the reflection environment, so glossy toy materials pick up a
 * blue sky and a crisp sun highlight without downloading an HDR. Clouds are real world
 * geometry (see level/ToyboxClouds.ts), not part of this low-resolution bake.
 *
 * Colours are authored in sRGB and converted to linear by THREE.Color.
 */
export const TOYBOX_SKY_COLORS = {
  zenith: 0x2c7fe6,
  upper: 0x5fb2ff,
  horizon: 0xcfeaff,
  below: 0xeef4ff,
} as const;

/** Fog colour that matches the sky's horizon band so distance fades into the sky. */
export const TOYBOX_FOG_COLOR = TOYBOX_SKY_COLORS.horizon;

/** Direction toward the sun; LightingSystem places the key light along the same vector. */
export const TOYBOX_SUN_DIRECTION = new THREE.Vector3(10, 30, 8).normalize();

const SKY_RADIUS = 50;

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = THREE.MathUtils.clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

/** Sky colour for a normalized view direction height (−1 below, +1 zenith). */
export function sampleToyboxSky(height: number, out: THREE.Color): THREE.Color {
  const zenith = _zenith.setHex(TOYBOX_SKY_COLORS.zenith);
  const upper = _upper.setHex(TOYBOX_SKY_COLORS.upper);
  const horizon = _horizon.setHex(TOYBOX_SKY_COLORS.horizon);
  const below = _below.setHex(TOYBOX_SKY_COLORS.below);
  if (height >= 0) {
    if (height < 0.28) return out.copy(horizon).lerp(upper, smoothstep(0, 0.28, height));
    return out.copy(upper).lerp(zenith, smoothstep(0.28, 1, height));
  }
  return out.copy(horizon).lerp(below, smoothstep(0, -0.35, height));
}

const _zenith = new THREE.Color();
const _upper = new THREE.Color();
const _horizon = new THREE.Color();
const _below = new THREE.Color();

/** Build the scene that PMREM bakes into the sky environment. Caller disposes it. */
export function createToyboxSkyScene(): THREE.Scene {
  const scene = new THREE.Scene();

  const domeGeometry = new THREE.SphereGeometry(SKY_RADIUS, 96, 48);
  const positions = domeGeometry.getAttribute("position");
  const colors = new Float32Array(positions.count * 3);
  const color = new THREE.Color();
  for (let i = 0; i < positions.count; i++) {
    sampleToyboxSky(positions.getY(i) / SKY_RADIUS, color);
    colors[i * 3] = color.r;
    colors[i * 3 + 1] = color.g;
    colors[i * 3 + 2] = color.b;
  }
  domeGeometry.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  const dome = new THREE.Mesh(
    domeGeometry,
    new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide, fog: false, depthWrite: false }),
  );
  scene.add(dome);

  // HDR sun disc + halo: drives crisp specular highlights on glossy surfaces.
  const sunPosition = TOYBOX_SUN_DIRECTION.clone().multiplyScalar(SKY_RADIUS * 0.8);
  const sun = new THREE.Mesh(
    new THREE.SphereGeometry(1.6, 24, 12),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(1, 0.94, 0.82).multiplyScalar(40), fog: false }),
  );
  sun.position.copy(sunPosition);
  scene.add(sun);
  const halo = new THREE.Mesh(
    new THREE.SphereGeometry(6, 24, 12),
    new THREE.MeshBasicMaterial({
      color: new THREE.Color(1, 0.92, 0.78).multiplyScalar(1.6),
      transparent: true,
      opacity: 0.35,
      depthWrite: false,
      fog: false,
    }),
  );
  halo.position.copy(sunPosition);
  scene.add(halo);

  return scene;
}

/** Dispose every geometry and material owned by a scene from createToyboxSkyScene(). */
export function disposeToyboxSkyScene(scene: THREE.Scene): void {
  scene.traverse((object) => {
    if (object instanceof THREE.Mesh) {
      object.geometry.dispose();
      (object.material as THREE.Material).dispose();
    }
  });
}
