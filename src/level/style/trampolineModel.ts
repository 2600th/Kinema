import * as THREE from "three";
import { createToyMaterial, TOY_PALETTE } from "./toyStyle";

/** Height of the mat above the trampoline's base. */
export const TRAMPOLINE_HEIGHT = 0.42;
/** Landing radius and launch speed handed to BouncePadSystem. */
export const TRAMPOLINE_BOUNCE = { strength: 13.5, radius: 0.95 } as const;

/** Toy trampoline: legs, a chunky rim and a dark mat, standing on its local origin. */
export function createTrampolineModel(): THREE.Group {
  const group = new THREE.Group();
  group.name = "Trampoline";
  const legMat = createToyMaterial(TOY_PALETTE.white, { roughness: 0.4 });
  const rimMat = createToyMaterial(TOY_PALETTE.coral, { roughness: 0.3 });
  const matMat = createToyMaterial(TOY_PALETTE.charcoal, { roughness: 0.6 });
  const legGeometry = new THREE.CylinderGeometry(0.07, 0.09, TRAMPOLINE_HEIGHT, 10);
  for (let i = 0; i < 4; i++) {
    const angle = (i / 4) * Math.PI * 2 + Math.PI / 4;
    const leg = new THREE.Mesh(legGeometry, legMat);
    leg.position.set(Math.cos(angle) * 0.85, TRAMPOLINE_HEIGHT / 2, Math.sin(angle) * 0.85);
    group.add(leg);
  }
  const rim = new THREE.Mesh(new THREE.TorusGeometry(1, 0.13, 12, 40).rotateX(Math.PI / 2), rimMat);
  rim.position.y = TRAMPOLINE_HEIGHT;
  const mat = new THREE.Mesh(new THREE.CylinderGeometry(0.92, 0.92, 0.05, 32), matMat);
  mat.position.y = TRAMPOLINE_HEIGHT;
  group.add(rim, mat);
  group.traverse((child) => {
    if (child instanceof THREE.Mesh) {
      child.castShadow = true;
      child.receiveShadow = true;
    }
  });
  group.userData.bouncePad = { ...TRAMPOLINE_BOUNCE };
  return group;
}
