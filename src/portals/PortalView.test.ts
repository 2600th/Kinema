import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { aimPortalCamera, PortalCamera, portalCorner } from "./PortalView";
import type { PortalFrame } from "./portalMath";

function frame(x: number, z: number, yaw: number): PortalFrame {
  return {
    position: new THREE.Vector3(x, 1.4, z),
    quaternion: new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw),
    halfWidth: 1,
    halfHeight: 1.4,
  };
}

describe("aimPortalCamera", () => {
  const a = frame(0, 0, 0); // faces +Z
  const b = frame(10, 0, Math.PI / 2); // faces +X

  it("projects the destination aperture exactly onto the full image", () => {
    const camera = new PortalCamera();
    const viewer = new THREE.Vector3(0.3, 1.6, 4);
    expect(aimPortalCamera(camera, viewer, a, b, 200, THREE.WebGLCoordinateSystem)).toBe(true);

    // A's corners, carried to B, must land on the NDC corners of the portal render.
    const project = (sx: number, sy: number) => {
      const corner = portalCorner(a, sx, sy, new THREE.Vector3());
      // Carry the corner through A -> B the same way the camera does.
      const local = corner.clone().sub(a.position);
      const carried = new THREE.Vector3(-local.x, local.y, -local.z).applyQuaternion(b.quaternion).add(b.position);
      return carried.applyMatrix4(camera.matrixWorldInverse).applyMatrix4(camera.projectionMatrix);
    };
    const bl = project(-1, -1);
    const tr = project(1, 1);
    expect(bl.x).toBeCloseTo(-1, 4);
    expect(bl.y).toBeCloseTo(-1, 4);
    expect(tr.x).toBeCloseTo(1, 4);
    expect(tr.y).toBeCloseTo(1, 4);
  });

  it("places the virtual eye behind the destination portal", () => {
    const camera = new PortalCamera();
    aimPortalCamera(camera, new THREE.Vector3(0, 1.6, 4), a, b, 200, THREE.WebGLCoordinateSystem);
    // Viewer 4 m in front of A becomes 4 m behind B (B faces +X, so behind is -X).
    expect(camera.position.x).toBeCloseTo(6, 4);
  });

  it("refuses a viewer behind the source portal", () => {
    const camera = new PortalCamera();
    expect(aimPortalCamera(camera, new THREE.Vector3(0, 1.6, -3), a, b, 200, THREE.WebGLCoordinateSystem)).toBe(false);
  });
});
